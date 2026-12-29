//! Asks GitHub whether there is a newer version. GitHub does not let web pages read its files.

use std::time::Duration;

use serde::Serialize;
use ureq::Agent;
use url::Url;

use crate::ota_signature::{self, Verdict};

const MANIFEST_URL: &str = "https://github.com/Danix29/GameBox/releases/latest/download/ota-manifest.json";
const SIGNATURE_URL: &str = "https://github.com/Danix29/GameBox/releases/latest/download/ota-manifest.sig";
/// GitHub answers a download with a redirect to one of its own file servers.
const HOSTS: [&str; 3] = [
    "github.com",
    "release-assets.githubusercontent.com",
    "objects.githubusercontent.com",
];
const MAX_REDIRECTS: usize = 4;
const MAX_BYTES: u64 = 64 * 1024;
const TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Debug, PartialEq, Eq)]
pub enum UpdateError {
    Offline,
    NotPublished,
    DownloadFailed,
    InvalidUrl,
    TooLarge,
    BadSignature,
}

impl UpdateError {
    /// The same names as in the Android app, so the page translates them once.
    pub fn code(&self) -> &'static str {
        match self {
            Self::Offline => "offline",
            Self::NotPublished => "not_published",
            Self::DownloadFailed => "download_failed",
            Self::InvalidUrl => "invalid_url",
            Self::TooLarge => "too_large",
            Self::BadSignature => "bad_signature",
        }
    }
}

/// Both files as they were published.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct SignedManifest {
    manifest: String,
    signature: String,
}

enum Answer {
    Text(String),
    Redirect(String),
}

pub fn fetch_manifest() -> Result<SignedManifest, UpdateError> {
    let agent: Agent = Agent::config_builder()
        .https_only(true)
        .http_status_as_error(false)
        // Followed by hand, to check each address before asking for it.
        .max_redirects(0)
        .max_redirects_will_error(false)
        .timeout_global(Some(TIMEOUT))
        .build()
        .into();
    read_signed(
        |url| follow(url, |address| request(&agent, address)),
        ota_signature::check,
    )
}

/// Nothing leaves here without a good signature.
fn read_signed(
    read: impl Fn(&str) -> Result<String, UpdateError>,
    check: impl Fn(&str, &str) -> Verdict,
) -> Result<SignedManifest, UpdateError> {
    let manifest = read(MANIFEST_URL)?;
    let signature = read(SIGNATURE_URL).map_err(|error| match error {
        // There is a release, but nobody signed it.
        UpdateError::NotPublished => UpdateError::BadSignature,
        other => other,
    })?;
    match check(&manifest, &signature) {
        Verdict::Valid => Ok(SignedManifest { manifest, signature }),
        verdict => {
            log::warn!("The release is not signed by us: {verdict:?}");
            Err(UpdateError::BadSignature)
        }
    }
}

fn follow(start: &str, get: impl Fn(&str) -> Result<Answer, UpdateError>) -> Result<String, UpdateError> {
    let mut url = start.to_owned();
    for _ in 0..=MAX_REDIRECTS {
        if !can_follow(&url) {
            return Err(UpdateError::InvalidUrl);
        }
        match get(&url)? {
            Answer::Text(text) => return Ok(text),
            Answer::Redirect(next) => url = next,
        }
    }
    Err(UpdateError::DownloadFailed)
}

fn can_follow(address: &str) -> bool {
    Url::parse(address).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str().is_some_and(|host| HOSTS.contains(&host))
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

fn request(agent: &Agent, url: &str) -> Result<Answer, UpdateError> {
    let mut response = agent.get(url).call().map_err(|error| {
        log::warn!("GitHub did not answer: {error}");
        UpdateError::Offline
    })?;
    match response.status().as_u16() {
        200 => response
            .body_mut()
            .with_config()
            .limit(MAX_BYTES)
            .read_to_vec()
            .map_err(|error| match error {
                ureq::Error::BodyExceedsLimit(_) => UpdateError::TooLarge,
                _ => UpdateError::Offline,
            })
            // The signature covers the exact bytes, so nothing here may repair them.
            .and_then(|bytes| String::from_utf8(bytes).map_err(|_| UpdateError::DownloadFailed))
            .map(Answer::Text),
        301 | 302 | 303 | 307 | 308 => response
            .headers()
            .get("location")
            .and_then(|location| location.to_str().ok())
            .map(|location| Answer::Redirect(location.to_owned()))
            .ok_or(UpdateError::DownloadFailed),
        404 => Err(UpdateError::NotPublished),
        _ => Err(UpdateError::DownloadFailed),
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use super::*;

    #[test]
    fn stays_inside_github() {
        for url in [
            MANIFEST_URL,
            SIGNATURE_URL,
            "https://release-assets.githubusercontent.com/x?sig=a%2Fb",
        ] {
            assert!(can_follow(url), "{url}");
        }
        for url in [
            "http://github.com/x",
            "https://evil.example/x",
            "https://raw.githubusercontent.com/evil/x",
            "https://github.com.evil.example/x",
            "https://github.com@evil.example/x",
            "https://user@github.com/x",
            "https://github.com:8443/x",
            "file:///etc/passwd",
            "/relative",
            "",
        ] {
            assert!(!can_follow(url), "{url}");
        }
    }

    #[test]
    fn follows_the_redirect_of_a_download() {
        let asset = "https://release-assets.githubusercontent.com/manifest";
        let visited = RefCell::new(Vec::new());
        let text = follow(MANIFEST_URL, |url| {
            visited.borrow_mut().push(url.to_owned());
            Ok(if url == asset {
                Answer::Text("{}".into())
            } else {
                Answer::Redirect(asset.into())
            })
        });
        assert_eq!(text.as_deref(), Ok("{}"));
        assert_eq!(visited.into_inner(), [MANIFEST_URL, asset]);
    }

    #[test]
    fn never_asks_a_strange_server() {
        let result = follow(MANIFEST_URL, |url| {
            assert_eq!(url, MANIFEST_URL);
            Ok(Answer::Redirect("https://evil.example/manifest".into()))
        });
        assert_eq!(result, Err(UpdateError::InvalidUrl));
    }

    #[test]
    fn gives_up_on_endless_redirects_and_passes_errors_on() {
        let endless = follow(MANIFEST_URL, |url| Ok(Answer::Redirect(url.to_owned())));
        assert_eq!(endless, Err(UpdateError::DownloadFailed));
        assert_eq!(
            follow(MANIFEST_URL, |_| Err(UpdateError::NotPublished)),
            Err(UpdateError::NotPublished)
        );
    }

    fn published(url: &str) -> Result<String, UpdateError> {
        Ok(if url == SIGNATURE_URL {
            "signature"
        } else {
            "manifest"
        }
        .to_owned())
    }

    #[test]
    fn hands_over_a_manifest_only_with_a_good_signature() {
        let signed = read_signed(published, |manifest, signature| {
            assert_eq!((manifest, signature), ("manifest", "signature"));
            Verdict::Valid
        });
        let expected = SignedManifest {
            manifest: "manifest".into(),
            signature: "signature".into(),
        };
        assert_eq!(signed, Ok(expected));
        for verdict in [
            Verdict::Malformed,
            Verdict::UnknownSchema,
            Verdict::UnknownKey,
            Verdict::BadSignature,
        ] {
            assert_eq!(
                read_signed(published, |_, _| verdict),
                Err(UpdateError::BadSignature)
            );
        }
    }

    #[test]
    fn a_release_without_signature_is_not_the_same_as_no_release() {
        let without = |missing: &'static str| {
            read_signed(
                move |url| {
                    if url == missing {
                        Err(UpdateError::NotPublished)
                    } else {
                        published(url)
                    }
                },
                |_, _| Verdict::Valid,
            )
        };
        assert_eq!(without(SIGNATURE_URL), Err(UpdateError::BadSignature));
        assert_eq!(without(MANIFEST_URL), Err(UpdateError::NotPublished));
        let offline = read_signed(|_| Err(UpdateError::Offline), |_, _| Verdict::Valid);
        assert_eq!(offline, Err(UpdateError::Offline));
    }

    #[test]
    fn every_error_has_its_own_code() {
        use UpdateError::*;
        let codes: std::collections::HashSet<_> = [
            Offline,
            NotPublished,
            DownloadFailed,
            InvalidUrl,
            TooLarge,
            BadSignature,
        ]
        .iter()
        .map(UpdateError::code)
        .collect();
        assert_eq!(codes.len(), 6);
    }
}
