use base64::Engine;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnDrawingGateConfig {
    pub enabled: bool,
    #[serde(default)]
    pub price_usd: Option<f64>,
    #[serde(default)]
    pub receipt_public_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    pub name: String,
    pub app_id: String,
    pub file_ending: String,
    #[serde(default)]
    pub studio_url: String,
    #[serde(default)]
    pub version_url: String,
    pub own_drawing_pass: OwnDrawingGateConfig,
}

const RAW_CONFIG: &str = include_str!("generated_config.json");

pub fn load_config() -> AppConfig {
    serde_json::from_str(RAW_CONFIG).expect("invalid embedded generated_config.json")
}

/// Canonical JSON serializer matching PetFile.canon in engine/petfile.js:
/// sorted object keys, no extra whitespace.
pub fn canonical_json(v: &Value) -> String {
    match v {
        Value::Array(arr) => {
            let parts: Vec<String> = arr.iter().map(canonical_json).collect();
            format!("[{}]", parts.join(","))
        }
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            let parts: Vec<String> = keys
                .into_iter()
                .map(|k| {
                    let k_json = serde_json::to_string(k).unwrap_or_else(|_| "\"\"".to_string());
                    format!("{}:{}", k_json, canonical_json(&map[k]))
                })
                .collect();
            format!("{{{}}}", parts.join(","))
        }
        _ => serde_json::to_string(v).unwrap_or_else(|_| "null".to_string()),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReceiptCheck {
    pub valid: bool,
    pub reason: String,
    #[serde(default)]
    pub product: String,
    #[serde(default)]
    pub issued: String,
}

fn decode_key_bytes(raw: &str) -> Result<[u8; 32], String> {
    let s = raw.trim();
    if s.len() == 64 && s.chars().all(|c| c.is_ascii_hexdigit()) {
        let mut out = [0u8; 32];
        for i in 0..32 {
            out[i] = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16)
                .map_err(|_| "Invalid public key hex".to_string())?;
        }
        return Ok(out);
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(s)
        .map_err(|_| "Invalid public key encoding".to_string())?;
    bytes
        .try_into()
        .map_err(|_| "Public key must be 32 bytes".to_string())
}

fn decode_sig_bytes(raw: &str) -> Result<[u8; 64], String> {
    let s = raw.trim();
    if s.len() == 128 && s.chars().all(|c| c.is_ascii_hexdigit()) {
        let mut out = [0u8; 64];
        for i in 0..64 {
            out[i] = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16)
                .map_err(|_| "Invalid signature hex".to_string())?;
        }
        return Ok(out);
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(s)
        .or_else(|_| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(s))
        .map_err(|_| "Invalid signature encoding".to_string())?;
    bytes
        .try_into()
        .map_err(|_| "Signature must be 64 bytes".to_string())
}

/// Offline Ed25519 receipt verification.
/// Receipt JSON must have `product`, `issued`, and `sig`.
/// Signature covers the canonical JSON object with `sig` removed.
pub fn verify_receipt_json(receipt_text: &str, cfg: &AppConfig) -> ReceiptCheck {
    if !cfg.own_drawing_pass.enabled {
        return ReceiptCheck {
            valid: true,
            reason: String::new(),
            product: String::new(),
            issued: String::new(),
        };
    }

    if receipt_text.len() > 16 * 1024 {
        return ReceiptCheck {
            valid: false,
            reason: "Receipt file is too large.".to_string(),
            product: String::new(),
            issued: String::new(),
        };
    }

    let val: Value = match serde_json::from_str(receipt_text) {
        Ok(v) => v,
        Err(_) => {
            return ReceiptCheck {
                valid: false,
                reason: "Receipt file is not valid JSON.".to_string(),
                product: String::new(),
                issued: String::new(),
            }
        }
    };

    let obj = match val.as_object() {
        Some(m) => m,
        None => {
            return ReceiptCheck {
                valid: false,
                reason: "Receipt must be a JSON object.".to_string(),
                product: String::new(),
                issued: String::new(),
            }
        }
    };

    let product = match obj.get("product").and_then(|v| v.as_str()) {
        Some(s) if !s.trim().is_empty() => s.trim().to_string(),
        _ => {
            return ReceiptCheck {
                valid: false,
                reason: "Receipt is missing product.".to_string(),
                product: String::new(),
                issued: String::new(),
            }
        }
    };

    let issued = match obj.get("issued").and_then(|v| v.as_str()) {
        Some(s) if !s.trim().is_empty() => s.trim().to_string(),
        _ => {
            return ReceiptCheck {
                valid: false,
                reason: "Receipt is missing issued date.".to_string(),
                product,
                issued: String::new(),
            }
        }
    };

    let sig_raw = match obj.get("sig").and_then(|v| v.as_str()) {
        Some(s) if !s.trim().is_empty() => s.trim(),
        _ => {
            return ReceiptCheck {
                valid: false,
                reason: "Receipt is missing signature.".to_string(),
                product,
                issued,
            }
        }
    };

    let pub_raw = match cfg.own_drawing_pass.receipt_public_key.as_deref() {
        Some(s) if !s.trim().is_empty() => s,
        _ => {
            return ReceiptCheck {
                valid: false,
                reason: "Build is missing receipt public key.".to_string(),
                product,
                issued,
            }
        }
    };

    let pub_bytes = match decode_key_bytes(pub_raw) {
        Ok(b) => b,
        Err(e) => {
            return ReceiptCheck {
                valid: false,
                reason: e,
                product,
                issued,
            }
        }
    };

    let vk = match VerifyingKey::from_bytes(&pub_bytes) {
        Ok(k) => k,
        Err(_) => {
            return ReceiptCheck {
                valid: false,
                reason: "Invalid Ed25519 public key.".to_string(),
                product,
                issued,
            }
        }
    };

    let sig_bytes = match decode_sig_bytes(sig_raw) {
        Ok(b) => b,
        Err(e) => {
            return ReceiptCheck {
                valid: false,
                reason: e,
                product,
                issued,
            }
        }
    };

    let sig = Signature::from_bytes(&sig_bytes);

    let mut payload = Map::new();
    for (k, v) in obj {
        if k != "sig" {
            payload.insert(k.clone(), v.clone());
        }
    }
    let message = canonical_json(&Value::Object(payload));

    match vk.verify(message.as_bytes(), &sig) {
        Ok(()) => ReceiptCheck {
            valid: true,
            reason: String::new(),
            product,
            issued,
        },
        Err(_) => ReceiptCheck {
            valid: false,
            reason: "Receipt signature does not match.".to_string(),
            product,
            issued,
        },
    }
}
