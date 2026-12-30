use base64::Engine;
use serde_json::Value;
use std::fs;
use std::path::Path;

fn main() {
    println!("cargo:rerun-if-changed=src/generated_config.json");
    let cfg_path = Path::new("src/generated_config.json");
    if cfg_path.exists() {
        let text = fs::read_to_string(cfg_path).expect("failed to read src/generated_config.json");
        let val: Value = serde_json::from_str(&text).expect("invalid JSON in src/generated_config.json");
        if let Some(gate) = val.get("ownDrawingPass") {
            if gate.get("enabled").and_then(|v| v.as_bool()) == Some(true) {
                let price = gate
                    .get("priceUsd")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                if !price.is_finite() || price <= 0.0 {
                    panic!("ownDrawingPass.enabled is true, but priceUsd is missing or invalid.");
                }
                let key_str = gate
                    .get("receiptPublicKey")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim();
                let decoded = base64::engine::general_purpose::STANDARD
                    .decode(key_str)
                    .expect("ownDrawingPass.receiptPublicKey must be valid base64");
                if decoded.len() != 32 {
                    panic!("ownDrawingPass.receiptPublicKey must decode to 32 bytes");
                }
            }
        }
    }
    tauri_build::build();
}
