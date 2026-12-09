fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        cc::Build::new()
            .file("src/vault_native.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .flag("-std=gnu11")
            .flag("-mmacosx-version-min=12.0")
            .compile("mailane_vault_native");
        for f in ["Foundation", "AppKit", "CoreGraphics"] {
            println!("cargo:rustc-link-lib=framework={f}");
        }
        println!("cargo:rustc-link-lib=objc");
        println!("cargo:rerun-if-changed=src/vault_native.m");
    }
    tauri_build::build();
}
