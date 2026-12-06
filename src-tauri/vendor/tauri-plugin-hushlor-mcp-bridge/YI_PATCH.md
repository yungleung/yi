# Yi patch: Tauri 2.13 Windows types

This is `tauri-plugin-hushlor-mcp-bridge` 0.14.3 from crates.io with only
the Windows dependency versions updated:

- `webview2-com`: `0.38` → `0.39`
- `windows`: `0.61` → `0.62`
- `windows-core`: `0.61` → `0.62`

Tauri 2.13 uses the newer WebView2 type tree. Keeping the bridge on the
older tree produced two `windows_core::Interface` traits and two
`ICoreWebView2Environment` types, so the plugin failed to compile on
Windows with `E0277`, `E0308`, and `E0599`.

Remove this vendored copy and return to the crates.io dependency when an
upstream bridge release declares the same Windows versions.
