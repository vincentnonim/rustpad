//! Optional access control for every route of the server.
//!
//! Authentication is disabled by default. Two modes can be enabled, but not
//! both at once:
//!
//! - [`Auth::Basic`]: HTTP Basic authentication checked against an htpasswd
//!   file containing bcrypt hashes (`htpasswd -nB user`).
//! - [`Auth::TrustedHeader`]: the request is accepted when an upstream
//!   authenticating proxy (oauth2-proxy, Authelia, Authentik, Traefik
//!   forward-auth...) has set a header such as `X-Forwarded-User`. This is only
//!   safe when the server cannot be reached except through that proxy.

use std::collections::HashMap;
use std::fs;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, bail, Context, Result};
use base64::Engine;
use dashmap::DashMap;
use log::warn;
use sha2::{Digest, Sha256};
use tokio::time::Instant;
use warp::http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode};
use warp::{filters::BoxedFilter, reject::Reject, Filter, Rejection, Reply};

/// How long a successfully verified `Authorization` header is remembered, so
/// that bcrypt does not run on every request.
const CACHE_TTL: Duration = Duration::from_secs(300);

/// Upper bound on the number of remembered headers.
const CACHE_MAX_ENTRIES: usize = 1024;

/// Realm sent in the `WWW-Authenticate` challenge.
const REALM: &str = "Rustpad";

/// Access control configuration for the server.
#[derive(Clone, Debug, Default)]
pub enum Auth {
    /// No authentication: every request is accepted (the default).
    #[default]
    None,
    /// HTTP Basic authentication against bcrypt hashes.
    Basic(Arc<BasicAuth>),
    /// Requests must carry this header, set by an authenticating proxy.
    TrustedHeader(HeaderName),
}

impl Auth {
    /// Build the configuration from the optional values of the
    /// `RUSTPAD_HTPASSWD` and `RUSTPAD_TRUSTED_USER_HEADER` variables.
    pub fn from_settings(htpasswd: Option<&str>, trusted_header: Option<&str>) -> Result<Self> {
        let htpasswd = htpasswd.filter(|s| !s.is_empty());
        let trusted_header = trusted_header.filter(|s| !s.is_empty());
        match (htpasswd, trusted_header) {
            (None, None) => Ok(Auth::None),
            (Some(path), None) => Ok(Auth::Basic(Arc::new(BasicAuth::from_file(path)?))),
            (None, Some(name)) => {
                let name = HeaderName::try_from(name)
                    .with_context(|| format!("invalid header name {name:?}"))?;
                Ok(Auth::TrustedHeader(name))
            }
            (Some(_), Some(_)) => {
                bail!("RUSTPAD_HTPASSWD and RUSTPAD_TRUSTED_USER_HEADER cannot be used together")
            }
        }
    }
}

/// Users and bcrypt hashes loaded from an htpasswd file.
pub struct BasicAuth {
    users: HashMap<String, String>,
    /// bcrypt hash of a random password, with the cost of the real hashes,
    /// checked for unknown users so that response times do not reveal which
    /// users exist.
    dummy_hash: String,
    /// Verified headers (SHA-256 of the header value) and when they expire.
    cache: DashMap<[u8; 32], Instant>,
}

impl std::fmt::Debug for BasicAuth {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("BasicAuth")
            .field("users", &self.users.len())
            .finish_non_exhaustive()
    }
}

impl BasicAuth {
    /// Load an htpasswd file. The file is read once, at startup.
    pub fn from_file(path: &str) -> Result<Self> {
        let content = fs::read_to_string(path)
            .with_context(|| format!("unable to read htpasswd file {path}"))?;
        Self::parse(&content).with_context(|| format!("invalid htpasswd file {path}"))
    }

    /// Parse htpasswd content: one `user:hash` per line, bcrypt hashes only.
    /// Empty lines and lines starting with `#` are ignored.
    pub fn parse(content: &str) -> Result<Self> {
        let mut users = HashMap::new();
        for (n, line) in content.lines().enumerate() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let (user, hash) = line
                .split_once(':')
                .ok_or_else(|| anyhow!("line {}: expected user:hash", n + 1))?;
            if user.is_empty() {
                bail!("line {}: empty user name", n + 1);
            }
            if !(hash.starts_with("$2a$") || hash.starts_with("$2b$") || hash.starts_with("$2y$")) {
                bail!(
                    "line {}: only bcrypt hashes are supported (htpasswd -nB {user})",
                    n + 1
                );
            }
            if users.insert(user.to_owned(), hash.to_owned()).is_some() {
                bail!("line {}: duplicate user {user}", n + 1);
            }
        }
        let Some(cost) = users
            .values()
            .filter_map(|h| h.get(4..6)?.parse().ok())
            .max()
        else {
            bail!("no user defined");
        };
        let dummy_hash = bcrypt::hash(rand::random::<u64>().to_string(), cost)
            .context("unable to compute the dummy bcrypt hash")?;
        Ok(Self {
            users,
            dummy_hash,
            cache: DashMap::new(),
        })
    }

    /// Check the value of an `Authorization` header.
    async fn verify(&self, value: &str) -> bool {
        let key: [u8; 32] = Sha256::digest(value.as_bytes()).into();
        if let Some(expiry) = self.cache.get(&key) {
            if *expiry > Instant::now() {
                return true;
            }
        }

        let Some((user, password)) = decode_basic(value) else {
            return false;
        };
        let (known, hash) = match self.users.get(&user) {
            Some(hash) => (true, hash.clone()),
            None => (false, self.dummy_hash.clone()),
        };
        let valid =
            tokio::task::spawn_blocking(move || bcrypt::verify(password, &hash).unwrap_or(false))
                .await
                .unwrap_or(false);

        if known && valid {
            if self.cache.len() >= CACHE_MAX_ENTRIES {
                self.cache.clear();
            }
            self.cache.insert(key, Instant::now() + CACHE_TTL);
            true
        } else {
            let user: String = user.chars().take(64).collect();
            warn!("authentication failed for user {user:?}");
            false
        }
    }
}

/// Decode `Basic <base64(user:password)>` into its two parts.
fn decode_basic(value: &str) -> Option<(String, String)> {
    let (scheme, encoded) = value.trim().split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("basic") {
        return None;
    }
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(encoded.trim())
        .ok()?;
    let decoded = String::from_utf8(decoded).ok()?;
    let (user, password) = decoded.split_once(':')?;
    Some((user.to_owned(), password.to_owned()))
}

/// Rejection for a request without valid credentials.
#[derive(Debug)]
struct Unauthorized;

impl Reject for Unauthorized {}

/// Rejection for a request that did not go through the authenticating proxy.
#[derive(Debug)]
struct MissingTrustedHeader;

impl Reject for MissingTrustedHeader {}

/// A filter that accepts the request only if it is authenticated.
pub(crate) fn filter(auth: Auth) -> BoxedFilter<()> {
    warp::header::headers_cloned()
        .and_then(move |headers: HeaderMap| {
            let auth = auth.clone();
            async move { check(&auth, &headers).await }
        })
        .untuple_one()
        .boxed()
}

async fn check(auth: &Auth, headers: &HeaderMap) -> Result<(), Rejection> {
    match auth {
        Auth::None => Ok(()),
        Auth::Basic(basic) => {
            let value = headers
                .get(header::AUTHORIZATION)
                .and_then(|v| v.to_str().ok());
            match value {
                Some(value) if basic.verify(value).await => Ok(()),
                _ => Err(warp::reject::custom(Unauthorized)),
            }
        }
        Auth::TrustedHeader(name) => {
            let present = headers
                .get(name)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| !v.trim().is_empty());
            if present {
                Ok(())
            } else {
                Err(warp::reject::custom(MissingTrustedHeader))
            }
        }
    }
}

/// Turn authentication rejections into responses; others are passed on.
pub(crate) async fn recover(err: Rejection) -> Result<warp::reply::Response, Rejection> {
    if err.find::<Unauthorized>().is_some() {
        let mut res =
            warp::reply::with_status("Unauthorized", StatusCode::UNAUTHORIZED).into_response();
        res.headers_mut().insert(
            header::WWW_AUTHENTICATE,
            HeaderValue::from_str(&format!("Basic realm=\"{REALM}\", charset=\"UTF-8\""))
                .expect("valid header value"),
        );
        Ok(res)
    } else if err.find::<MissingTrustedHeader>().is_some() {
        Ok(warp::reply::with_status("Forbidden", StatusCode::FORBIDDEN).into_response())
    } else {
        Err(err)
    }
}
