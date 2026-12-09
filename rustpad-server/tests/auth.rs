//! Tests for the optional authentication of every route.

use std::sync::Arc;

use anyhow::Result;
use base64::Engine;
use common::*;
use rustpad_server::{
    auth::{Auth, BasicAuth},
    server, ServerConfig,
};
use serde_json::json;
use warp::{filters::BoxedFilter, http::StatusCode, Reply};

pub mod common;

fn basic_header(user: &str, password: &str) -> String {
    let encoded = base64::engine::general_purpose::STANDARD.encode(format!("{user}:{password}"));
    format!("Basic {encoded}")
}

fn basic_server() -> Result<BoxedFilter<(impl Reply,)>> {
    let hash = bcrypt::hash("s3cret", 4)?;
    let htpasswd = format!("# comment\n\nalice:{hash}\n");
    Ok(server(ServerConfig {
        auth: Auth::Basic(Arc::new(BasicAuth::parse(&htpasswd)?)),
        ..Default::default()
    }))
}

async fn status(
    filter: &BoxedFilter<(impl Reply + 'static,)>,
    path: &str,
    header: Option<(&str, &str)>,
) -> StatusCode {
    let mut req = warp::test::request().path(path);
    if let Some((name, value)) = header {
        req = req.header(name, value);
    }
    req.reply(filter).await.status()
}

#[tokio::test]
async fn test_basic_rejects_missing_or_wrong_credentials() -> Result<()> {
    env_logger::try_init().ok();
    let filter = basic_server()?;

    let wrong_password = basic_header("alice", "wrong");
    let unknown_user = basic_header("bob", "s3cret");
    let cases = [
        None,
        Some(("authorization", wrong_password.as_str())),
        Some(("authorization", unknown_user.as_str())),
        Some(("authorization", "Basic !!!not-base64")),
        Some(("authorization", "Bearer abc")),
    ];
    for path in ["/", "/index.html", "/api/stats", "/api/text/doc"] {
        for header in cases {
            assert_eq!(
                status(&filter, path, header).await,
                401,
                "{path} {header:?}"
            );
        }
    }

    let resp = warp::test::request()
        .path("/api/stats")
        .reply(&filter)
        .await;
    assert_eq!(
        resp.headers()["www-authenticate"],
        "Basic realm=\"Rustpad\", charset=\"UTF-8\""
    );

    let socket = warp::test::ws()
        .path("/api/socket/doc")
        .handshake(filter.clone())
        .await;
    assert!(
        socket.is_err(),
        "WebSocket must be refused without credentials"
    );
    Ok(())
}

#[tokio::test]
async fn test_basic_accepts_valid_credentials() -> Result<()> {
    env_logger::try_init().ok();
    let filter = basic_server()?;
    let valid = basic_header("alice", "s3cret");

    // Twice: the second request is answered from the cache.
    for _ in 0..2 {
        assert_eq!(
            status(&filter, "/api/stats", Some(("authorization", &valid))).await,
            200
        );
    }

    let client = warp::test::ws()
        .path("/api/socket/doc")
        .header("authorization", &valid)
        .handshake(filter.clone())
        .await?;
    let mut client = JsonSocket::from(client);
    assert_eq!(client.recv().await?, json!({ "Identity": 0 }));

    // Routes that do not exist still answer 404 once authenticated.
    assert_eq!(
        status(&filter, "/api/nope", Some(("authorization", &valid))).await,
        404
    );
    Ok(())
}

#[tokio::test]
async fn test_trusted_header() -> Result<()> {
    env_logger::try_init().ok();
    let filter = server(ServerConfig {
        auth: Auth::from_settings(None, Some("X-Forwarded-User"))?,
        ..Default::default()
    });

    assert_eq!(status(&filter, "/api/stats", None).await, 403);
    assert_eq!(
        status(&filter, "/api/stats", Some(("x-forwarded-user", ""))).await,
        403
    );
    assert_eq!(
        status(&filter, "/api/stats", Some(("x-forwarded-user", "  "))).await,
        403
    );
    assert_eq!(
        status(&filter, "/api/stats", Some(("x-forwarded-user", "alice"))).await,
        200
    );

    let refused = warp::test::ws()
        .path("/api/socket/doc")
        .handshake(filter.clone())
        .await;
    assert!(refused.is_err());

    let client = warp::test::ws()
        .path("/api/socket/doc")
        .header("X-Forwarded-User", "alice")
        .handshake(filter.clone())
        .await?;
    let mut client = JsonSocket::from(client);
    assert_eq!(client.recv().await?, json!({ "Identity": 0 }));
    Ok(())
}

#[tokio::test]
async fn test_no_auth_by_default() -> Result<()> {
    let filter = server(ServerConfig::default());
    assert_eq!(status(&filter, "/api/stats", None).await, 200);
    assert!(matches!(Auth::from_settings(None, None)?, Auth::None));
    assert!(matches!(
        Auth::from_settings(Some(""), Some(""))?,
        Auth::None
    ));
    Ok(())
}

#[test]
fn test_settings_validation() {
    assert!(
        Auth::from_settings(Some("/x"), Some("X-User")).is_err(),
        "both modes at once"
    );
    assert!(Auth::from_settings(None, Some("bad header")).is_err());
    assert!(Auth::from_settings(Some("/does/not/exist"), None).is_err());

    assert!(BasicAuth::parse("").is_err(), "no user");
    assert!(BasicAuth::parse("# only a comment\n").is_err());
    assert!(BasicAuth::parse("alice").is_err(), "no hash");
    assert!(BasicAuth::parse(":$2y$04$abc").is_err(), "empty user");
    assert!(
        BasicAuth::parse("alice:$apr1$abc$def").is_err(),
        "MD5 not supported"
    );
    assert!(
        BasicAuth::parse("alice:{SHA}abc=").is_err(),
        "SHA-1 not supported"
    );
    let hash = bcrypt::hash("x", 4).unwrap();
    assert!(
        BasicAuth::parse(&format!("a:{hash}\na:{hash}")).is_err(),
        "duplicate user"
    );
    assert!(
        BasicAuth::parse(&format!("a:{hash}\r\nb:{hash}\r\n")).is_ok(),
        "CRLF"
    );
}
