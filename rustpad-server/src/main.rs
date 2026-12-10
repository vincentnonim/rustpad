use log::{info, warn};
use rustpad_server::{auth::Auth, database::Database, server, ServerConfig};

#[tokio::main]
async fn main() {
    dotenvy::dotenv().ok();
    env_logger::init();

    let port = std::env::var("PORT")
        .unwrap_or_else(|_| String::from("3030"))
        .parse()
        .expect("Unable to parse PORT");

    let config = ServerConfig {
        expiry_days: std::env::var("EXPIRY_DAYS")
            .unwrap_or_else(|_| String::from("1"))
            .parse()
            .expect("Unable to parse EXPIRY_DAYS"),
        database: match std::env::var("SQLITE_URI") {
            Ok(uri) => Some(
                Database::new(&uri)
                    .await
                    .expect("Unable to connect to SQLITE_URI"),
            ),
            Err(_) => None,
        },
        auth: Auth::from_settings(
            std::env::var("RUSTPAD_HTPASSWD").ok().as_deref(),
            std::env::var("RUSTPAD_TRUSTED_USER_HEADER").ok().as_deref(),
        )
        .unwrap_or_else(|e| panic!("Invalid authentication settings: {e:#}")),
    };

    match &config.auth {
        Auth::None => info!("authentication disabled"),
        Auth::Basic(_) => info!("HTTP Basic authentication enabled (RUSTPAD_HTPASSWD)"),
        Auth::TrustedHeader(name) => warn!(
            "trusting the {name} header set by an authenticating proxy: \
             the server must not be reachable except through that proxy"
        ),
    }

    warp::serve(server(config)).run(([0, 0, 0, 0], port)).await;
}
