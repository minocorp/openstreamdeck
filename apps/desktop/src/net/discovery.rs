use mdns_sd::{ServiceDaemon, ServiceInfo};

pub const SERVICE_TYPE: &str = "_openstreamdeck._tcp.local.";

pub fn advertise(desktop_id: &str, port: u16) -> Result<(ServiceDaemon, String), mdns_sd::Error> {
    let daemon = ServiceDaemon::new()?;
    let service = ServiceInfo::new(
        SERVICE_TYPE,
        desktop_id,
        &format!("{desktop_id}.local."),
        "",
        port,
        [("id", desktop_id)].as_slice(),
    )?
    .enable_addr_auto();
    let name = service.get_fullname().to_owned();
    daemon.register(service)?;
    Ok((daemon, name))
}
