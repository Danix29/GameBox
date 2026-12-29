//! Post-quantum signature of the releases: FIPS 204, ML-DSA-65, over `ota-manifest.json`.
//! The same rules as packages/core/src/ota-signature.ts and OtaSignature.kt. The three answer to
//! fixtures/pqc-ota-vectors.json.

use base64::{Engine, engine::general_purpose::STANDARD};
use ml_dsa::{EncodedVerifyingKey, MlDsa65, Signature, VerifyingKey};
use serde::Deserialize;
use sha2::{Digest, Sha256};

/// The keys that the three apps trust. The page and the Android app take them from the same file.
const TRUSTED_KEYS: &str = include_str!("../../../../packages/core/src/ota-public-keys.json");
const HEADER: &str = "gamebox-ota-signature-v";
/// FIPS 204 mixes it into what is signed: a signature made for something else is worth nothing here.
const CONTEXT: &[u8] = b"gamebox-ota-v1";
const MAX_SIGNATURES: usize = 4;
const KEY_ID_CHARS: usize = 16;
/// 3309 bytes, which in base64 leave neither padding nor spare bits.
const SIGNATURE_CHARS: usize = 4412;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Verdict {
    Valid,
    Malformed,
    UnknownSchema,
    UnknownKey,
    BadSignature,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TrustedKeys {
    public_keys: Vec<String>,
}

/// Checks the manifest with the keys of this app.
pub fn check(manifest: &str, signature_file: &str) -> Verdict {
    // Without keys, nothing can be trusted.
    let keys = serde_json::from_str::<TrustedKeys>(TRUSTED_KEYS)
        .map_or_else(|_| Vec::new(), |file| file.public_keys);
    check_with(manifest, signature_file, &keys)
}

/// One good signature of a key we trust is enough, so that a release can carry the old key and the new one.
fn check_with(manifest: &str, signature_file: &str, public_keys: &[String]) -> Verdict {
    let (version, signatures) = match parse(signature_file) {
        Ok(parsed) => parsed,
        Err(verdict) => return verdict,
    };
    let keys: Vec<_> = public_keys
        .iter()
        .filter_map(|key| STANDARD.decode(key).ok())
        .collect();
    let payload = signed_payload(version, manifest);
    let mut verdict = Verdict::UnknownKey;
    for (key_id, signature) in signatures {
        let Some(key) = keys.iter().find(|key| key_id_of(key) == key_id) else {
            continue;
        };
        if is_signed(&payload, signature, key) {
            return Verdict::Valid;
        }
        verdict = Verdict::BadSignature;
    }
    verdict
}

type SignatureLine<'a> = (&'a str, &'a str);

fn parse(file: &str) -> Result<(&str, Vec<SignatureLine<'_>>), Verdict> {
    let (schema, body) = file
        .strip_prefix(HEADER)
        .and_then(|rest| rest.split_once('\n'))
        .ok_or(Verdict::Malformed)?;
    if !(1..=4).contains(&schema.len()) || !is_digits(schema) {
        return Err(Verdict::Malformed);
    }
    if schema != "1" {
        return Err(Verdict::UnknownSchema);
    }
    let mut lines = body.strip_suffix('\n').ok_or(Verdict::Malformed)?.split('\n');
    let version = lines
        .next()
        .filter(|version| is_version(version))
        .ok_or(Verdict::Malformed)?;
    let signatures = lines
        .map(parse_line)
        .collect::<Option<Vec<_>>>()
        .ok_or(Verdict::Malformed)?;
    if (1..=MAX_SIGNATURES).contains(&signatures.len()) {
        Ok((version, signatures))
    } else {
        Err(Verdict::Malformed)
    }
}

fn parse_line(line: &str) -> Option<SignatureLine<'_>> {
    let (key_id, signature) = line.split_once(' ')?;
    let is_id = key_id.len() == KEY_ID_CHARS
        && key_id
            .bytes()
            .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'));
    let is_base64 = signature.len() == SIGNATURE_CHARS
        && signature
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/'));
    (is_id && is_base64).then_some((key_id, signature))
}

fn is_digits(text: &str) -> bool {
    text.bytes().all(|byte| byte.is_ascii_digit())
}

/// The same numbers as `versionSchema` in packages/core/src/updates.ts.
fn is_version(text: &str) -> bool {
    let parts: Vec<_> = text.split('.').collect();
    parts.len() == 3
        && parts.iter().zip([4, 2, 2]).all(|(part, max_digits)| {
            (1..=max_digits).contains(&part.len())
                && is_digits(part)
                && (*part == "0" || !part.starts_with('0'))
        })
}

fn signed_payload(version: &str, manifest: &str) -> Vec<u8> {
    let hash = to_hex(&Sha256::digest(manifest.as_bytes()));
    format!(
        "v1\n{version}\n{hash}\nhttps://github.com/Danix29/GameBox/releases/download/v{version}/ota-manifest.json"
    )
    .into_bytes()
}

fn key_id_of(public_key: &[u8]) -> String {
    to_hex(&Sha256::digest(public_key)[..KEY_ID_CHARS / 2])
}

fn to_hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

fn is_signed(payload: &[u8], signature: &str, public_key: &[u8]) -> bool {
    let Ok(key) = EncodedVerifyingKey::<MlDsa65>::try_from(public_key) else {
        return false;
    };
    STANDARD
        .decode(signature)
        .ok()
        .and_then(|bytes| Signature::<MlDsa65>::try_from(bytes.as_slice()).ok())
        .is_some_and(|signature| {
            VerifyingKey::<MlDsa65>::decode(&key).verify_with_context(payload, CONTEXT, &signature)
        })
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use ml_dsa::{ExpandedSigningKey, Seed};

    use super::*;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Key {
        seed: String,
        id: String,
        public_key: String,
    }

    #[derive(Deserialize)]
    struct Signing {
        key: String,
        version: String,
        manifest: String,
        payload: String,
        signature: String,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Case {
        name: String,
        expected: String,
        trusted_keys: Vec<String>,
        manifest: String,
        signature: String,
    }

    #[derive(Deserialize)]
    struct Vectors {
        context: String,
        keys: HashMap<String, Key>,
        signing: Signing,
        cases: Vec<Case>,
    }

    fn vectors() -> Vectors {
        serde_json::from_str(include_str!("../../../../fixtures/pqc-ota-vectors.json")).unwrap()
    }

    fn signing_key(key: &Key) -> ExpandedSigningKey<MlDsa65> {
        ExpandedSigningKey::from_seed(
            &Seed::try_from(STANDARD.decode(&key.seed).unwrap().as_slice()).unwrap(),
        )
    }

    #[test]
    fn gives_the_verdict_of_every_shared_vector() {
        let Vectors {
            context, keys, cases, ..
        } = vectors();
        assert_eq!(context.as_bytes(), CONTEXT);
        assert!(cases.len() >= 30, "only {} cases", cases.len());
        for case in cases {
            let trusted: Vec<_> = case
                .trusted_keys
                .iter()
                .map(|name| keys[name].public_key.clone())
                .collect();
            let expected = match case.expected.as_str() {
                "valid" => Verdict::Valid,
                "malformed" => Verdict::Malformed,
                "unknown_schema" => Verdict::UnknownSchema,
                "unknown_key" => Verdict::UnknownKey,
                "bad_signature" => Verdict::BadSignature,
                other => panic!("unknown verdict {other}"),
            };
            assert_eq!(
                check_with(&case.manifest, &case.signature, &trusted),
                expected,
                "{}",
                case.name
            );
        }
    }

    #[test]
    fn signs_the_same_bytes_with_the_same_seed() {
        let Vectors { keys, signing, .. } = vectors();
        let payload = signed_payload(&signing.version, &signing.manifest);
        assert_eq!(STANDARD.encode(&payload), signing.payload);
        let signature = signing_key(&keys[&signing.key])
            .sign_deterministic(&payload, CONTEXT)
            .unwrap();
        assert_eq!(STANDARD.encode(signature.encode()), signing.signature);
    }

    #[test]
    fn gets_the_same_public_key_from_the_same_seed() {
        for key in vectors().keys.values() {
            let public_key = signing_key(key).verifying_key().encode();
            assert_eq!(key_id_of(&public_key), key.id);
            assert_eq!(STANDARD.encode(public_key), key.public_key);
        }
    }

    #[test]
    fn embeds_real_keys_and_none_of_the_tests() {
        let trusted: TrustedKeys = serde_json::from_str(TRUSTED_KEYS).unwrap();
        for key in &trusted.public_keys {
            assert_eq!(STANDARD.decode(key).unwrap().len(), 1952);
        }
        let Vectors { keys, cases, .. } = vectors();
        assert!(
            keys.values()
                .all(|key| !trusted.public_keys.contains(&key.public_key))
        );
        assert_eq!(
            check(&cases[0].manifest, &cases[0].signature),
            Verdict::UnknownKey
        );
    }

    #[test]
    fn a_broken_key_opens_nothing() {
        let Vectors { cases, .. } = vectors();
        for key in ["", "AAAA", "not base64"] {
            let verdict = check_with(&cases[0].manifest, &cases[0].signature, &[key.to_owned()]);
            assert_eq!(verdict, Verdict::UnknownKey, "{key}");
        }
        assert!(!is_signed(b"", "", &[0; 7]));
    }
}
