//! The website itself inside the app (owner's decision, Dec 6): while the hospital can be reached the window shows the real website,
//! every section exactly as on the web, signed in as the person signed in on the app. Without the internet the window comes back to the
//! app's own screens (offline records, the downtime copy, computers on the hospital network) by itself.
//! The website never gets the app's commands (Tauri gives none to remote pages) nor the app's tokens: it gets its own session from a
//! one-time ticket (apps/hospital/src/server/site-handoff.ts).

use crate::{creds, lock, AppState};
use med_sync::SyncError;
use serde::Serialize;
use std::time::Duration;
use tauri::{Manager, State, Url};

/// The app's own page, as the webview serves it on this system.
pub fn local_url() -> &'static str {
    if cfg!(windows) { "http://tauri.localhost/index.html" } else { "tauri://localhost/index.html" }
}

fn host_of(u: &str) -> Option<String> {
    Url::parse(u).ok()?.host_str().map(str::to_string)
}

/// Pages the window may show: the app's own, the website, and the sign-in services the website sends people to (Google, Supabase).
/// Anything else opens in the person's own browser.
pub fn allowed(url: &Url, site_host: &str) -> bool {
    let host = url.host_str().unwrap_or("");
    match url.scheme() {
        "tauri" | "about" | "data" | "blob" => true,
        "http" => host == "tauri.localhost" || host == "127.0.0.1",
        "https" => host == site_host || host == "tauri.localhost" || host == "accounts.google.com" || host.ends_with(".supabase.co"),
        _ => false,
    }
}

/// A small button on the website's pages to come back to the app's own screens (offline records, other computers). Runs in the page,
/// with no access to anything of the app.
pub fn back_button_script(site_host: &str) -> String {
    format!(
        r##"(function(){{if(location.hostname!=={host:?})return;function add(){{if(document.getElementById("med-app-back"))return;var a=document.createElement("a");a.id="med-app-back";a.href={local:?}+"#home";a.textContent="شاشات الطوارئ";a.setAttribute("style","position:fixed;left:16px;bottom:16px;z-index:2147483647;padding:8px 14px;border-radius:999px;font:600 13px system-ui,sans-serif;text-decoration:none;color:#fff;background:rgba(20,40,40,.78);backdrop-filter:blur(8px);box-shadow:0 4px 18px rgba(0,0,0,.25)");document.body.appendChild(a);}}if(document.body)add();else document.addEventListener("DOMContentLoaded",add);}})();"##,
        host = site_host,
        local = local_url()
    )
}

#[derive(Serialize)]
pub struct SiteOpen {
    /// Where the page goes: the ticket form's target, or the website's sign-in page.
    url: String,
    ticket: Option<String>,
}

/// Opens the website for the signed-in person: with the MED account, a ticket that signs them in there too; with a name and code
/// (or no account e-mail), the website's own sign-in page.
#[tauri::command]
pub async fn open_site(app: tauri::AppHandle, state: State<'_, AppState>) -> Result<SiteOpen, SyncError> {
    let site = state.gateway.site().to_string();
    if !state.gateway.reachable().await {
        return Err(SyncError::Offline);
    }
    let by_account = lock(&state.desk).as_ref().is_some_and(|d| d.by_account && d.offline_pin.is_none());
    let ticket = if by_account {
        let (_, token) = creds(&app, &state).await?;
        state.gateway.site_ticket(&token).await.unwrap_or(None)
    } else {
        None
    };
    let url = if ticket.is_some() { format!("{site}/api/sync/v1/start/site") } else { format!("{site}/ar/sign-in") };
    Ok(SiteOpen { url, ticket })
}

/// While the window shows the website, checks every 10 seconds that it still answers; when it does not, the window comes back to
/// the app's own screens (they say why).
pub fn watch(app: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        let site_host = host_of(app.state::<AppState>().gateway.site()).unwrap_or_default();
        loop {
            tokio::time::sleep(Duration::from_secs(10)).await;
            let Some(win) = app.get_webview_window("main") else { continue };
            let on_site = win.url().ok().and_then(|u| u.host_str().map(str::to_string)).is_some_and(|h| h == site_host);
            if !on_site || app.state::<AppState>().gateway.reachable().await {
                continue;
            }
            if let Ok(u) = Url::parse(&format!("{}#offline", local_url())) {
                let _ = win.navigate(u);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_app_the_site_and_sign_in_services_open_in_the_window() {
        let ok = |u: &str| allowed(&Url::parse(u).unwrap(), "medflow.dpdns.org");
        assert!(ok("https://medflow.dpdns.org/ar/app"));
        assert!(ok("http://tauri.localhost/index.html"));
        assert!(ok("https://accounts.google.com/o/oauth2"));
        assert!(ok("https://abc.supabase.co/auth/v1/authorize"));
        assert!(!ok("https://evil.example/"));
        assert!(!ok("http://medflow.dpdns.org/"));
        assert!(!ok("file:///c:/x"));
    }
}
