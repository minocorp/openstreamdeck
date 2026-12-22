use std::net::Ipv4Addr;

use windows::Win32::{
    Foundation::{ERROR_BUFFER_OVERFLOW, ERROR_SUCCESS},
    NetworkManagement::{
        IpHelper::{
            GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST,
            GetAdaptersAddresses, IF_TYPE_SOFTWARE_LOOPBACK, IF_TYPE_TUNNEL, IP_ADAPTER_ADDRESSES_LH,
        },
        Ndis::IfOperStatusUp,
    },
    Networking::WinSock::{AF_INET, SOCKADDR_IN},
};

use super::pwstr_to_string;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
struct AddressCandidate {
    is_virtual: bool,
    is_tunnel: bool,
    no_gateway: bool,
    not_private: bool,
    ip: Ipv4Addr,
}

/// Lists local IPv4 addresses, prioritizing physical LAN/Wi-Fi adapters with a default gateway over VPN/Tailscale
/// tunnels and virtual NICs such as WSL, Hyper-V, or Docker switches so phones connect on the first candidate IP.
pub fn local_addresses() -> Option<Vec<Ipv4Addr>> {
    let flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER | GAA_FLAG_INCLUDE_GATEWAYS;
    let mut size = 16 * 1024u32;
    // Allocate as u64 so IP_ADAPTER_ADDRESSES_LH pointers are properly 8-byte aligned.
    let mut buffer = vec![0u64; (size as usize).div_ceil(8)];
    let mut status = unsafe {
        GetAdaptersAddresses(
            AF_INET.0 as u32,
            flags,
            None,
            Some(buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>()),
            &mut size,
        )
    };
    if status == ERROR_BUFFER_OVERFLOW.0 {
        buffer.resize((size as usize).div_ceil(8), 0);
        status = unsafe {
            GetAdaptersAddresses(
                AF_INET.0 as u32,
                flags,
                None,
                Some(buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>()),
                &mut size,
            )
        };
    }
    if status != ERROR_SUCCESS.0 {
        return None;
    }

    let mut candidates: Vec<AddressCandidate> = Vec::new();
    let mut current = buffer.as_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
    while !current.is_null() {
        let adapter = unsafe { &*current };
        current = adapter.Next;
        if adapter.OperStatus != IfOperStatusUp || adapter.IfType == IF_TYPE_SOFTWARE_LOOPBACK {
            continue;
        }
        let description = pwstr_to_string(adapter.Description).to_ascii_lowercase();
        let friendly = pwstr_to_string(adapter.FriendlyName).to_ascii_lowercase();
        let is_pseudo_tunnel = adapter.IfType == IF_TYPE_TUNNEL
            && [description.as_str(), friendly.as_str()].iter().any(|name| {
                name.contains("teredo") || name.contains("isatap") || name.contains("6to4") || name.contains("ip-https")
            });
        if is_pseudo_tunnel {
            continue;
        }
        let is_tunnel = adapter.IfType == IF_TYPE_TUNNEL
            || [description.as_str(), friendly.as_str()]
                .iter()
                .any(|name| name.contains("tailscale") || name.contains("wireguard") || name.contains("wintun"));
        let has_gateway = !adapter.FirstGatewayAddress.is_null();
        let is_virtual = !is_tunnel
            && [description.as_str(), friendly.as_str()].iter().any(|name| {
                name.contains("vethernet")
                    || name.contains("hyper-v")
                    || name.contains("wsl")
                    || name.contains("virtualbox")
                    || name.contains("vmware")
                    || name.contains("loopback")
                    || name.contains("docker")
            });
        let mut unicast = adapter.FirstUnicastAddress;
        while !unicast.is_null() {
            let entry = unsafe { &*unicast };
            unicast = entry.Next;
            let sockaddr = entry.Address.lpSockaddr;
            if sockaddr.is_null() || unsafe { (*sockaddr).sa_family } != AF_INET {
                continue;
            }
            let ipv4 = unsafe { &*sockaddr.cast::<SOCKADDR_IN>() };
            let ip = Ipv4Addr::from(u32::from_be(unsafe { ipv4.sin_addr.S_un.S_addr }));
            if !ip.is_loopback() && !ip.is_link_local() && !ip.is_unspecified() {
                candidates.push(AddressCandidate {
                    is_virtual,
                    is_tunnel,
                    no_gateway: !has_gateway,
                    not_private: !ip.is_private(),
                    ip,
                });
            }
        }
    }
    if candidates.is_empty() {
        return None;
    }
    candidates.sort();
    let mut addresses: Vec<Ipv4Addr> = candidates.into_iter().map(|candidate| candidate.ip).collect();
    addresses.dedup();
    Some(addresses)
}
