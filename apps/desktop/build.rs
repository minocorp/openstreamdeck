fn main() -> Result<(), Box<dyn std::error::Error>> {
    let proto = "../../protocol/deck/v1/deck.proto";
    println!("cargo:rerun-if-changed={proto}");
    let mut config = prost_build::Config::new();
    config.protoc_executable(protoc_bin_vendored::protoc_bin_path()?);
    config.bytes(["."]);
    config.compile_protos(&[proto], &["../../protocol"])?;
    Ok(())
}
