use std::{path::PathBuf, process::Command};
fn xcrun(args: &[&str]) -> String {
    let output = Command::new("xcrun")
        .args(args)
        .output()
        .expect("Xcode tools required");
    assert!(
        output.status.success(),
        "xcrun failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8(output.stdout)
        .expect("Xcode path")
        .trim()
        .to_owned()
}
fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        let arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap();
        let arch = match arch.as_str() {
            "aarch64" => "arm64",
            "x86_64" => "x86_64",
            _ => panic!("Unsupported macOS architecture"),
        };
        let target = format!("{arch}-apple-macosx15.0");
        let sdk = xcrun(&["--sdk", "macosx", "--show-sdk-path"]);
        let swift = PathBuf::from(xcrun(&["--find", "swiftc"]));
        let out = PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
        let lib = out.join("libmailane_enclave.a");
        let status = Command::new(&swift)
            .args([
                "-swift-version",
                "5",
                "-O",
                "-parse-as-library",
                "-emit-library",
                "-static",
                "-module-name",
                "MailaneEnclave",
                "-target",
                &target,
                "-sdk",
                &sdk,
                "src/vault_enclave.swift",
                "-o",
            ])
            .arg(&lib)
            .status()
            .expect("Swift compiler");
        assert!(status.success(), "Secure Enclave bridge compilation failed");
        println!("cargo:rustc-link-search=native={}", out.display());
        println!("cargo:rustc-link-lib=static=mailane_enclave");
        println!("cargo:rustc-link-search=native={}/usr/lib/swift", sdk);
        println!(
            "cargo:rustc-link-search=native={}",
            swift
                .parent()
                .unwrap()
                .parent()
                .unwrap()
                .join("lib/swift/macosx")
                .display()
        );
        println!("cargo:rustc-link-arg=-Wl,-rpath,/usr/lib/swift");
        println!("cargo:rerun-if-changed=src/vault_enclave.swift");
        cc::Build::new()
            .file("src/vault_native.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .flag("-std=gnu11")
            .flag("-mmacosx-version-min=15.0")
            .compile("mailane_vault_native");
        for f in [
            "Foundation",
            "AppKit",
            "Security",
            "LocalAuthentication",
            "CoreGraphics",
            "IOKit",
            "CryptoKit",
        ] {
            println!("cargo:rustc-link-lib=framework={f}");
        }
        println!("cargo:rustc-link-lib=objc");
        println!("cargo:rerun-if-changed=src/vault_native.m");
        println!("cargo:rerun-if-changed=src/vault_idle.h");
    }
    tauri_build::build();
}
