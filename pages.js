// Declarative page/section definitions bound to real UCI config read from
// this router, plus the generic rendering engine (app.js) that turns them
// into forms.
//
// Field keys and section names below were pulled live from the router's own
// `/uci get` responses (see the project history), not guessed -- except
// where a section explicitly has no live instance on this router (a
// WireGuard interface, a DDNS service, a DHCP static lease), which is
// called out in that section's `note`.

// ---- field helpers ----
const F = {
  text: (key, label, extra) => ({ key, label, type: "text", ...extra }),
  password: (key, label, extra) => ({ key, label, type: "password", ...extra }),
  number: (key, label, extra) => ({ key, label, type: "number", ...extra }),
  bool: (key, label, extra) => ({ key, label, type: "bool", ...extra }),
  select: (key, label, options, extra) => ({ key, label, type: "select", options, ...extra }),
  list: (key, label, extra) => ({ key, label, type: "list", ...extra }), // comma-separated <-> uci list
  readonly: (key, label, extra) => ({ key, label, type: "readonly", ...extra }),
};

const YESNO = [["1", "Yes"], ["0", "No"]];

// ============================================================ PAGES =====

const PAGES = [

{ id: "overview", title: "Overview", icon: "⌂", sections: [
  { kind: "custom", title: "Router", render: renderOverview },
]},

{ id: "internet", title: "Internet (WAN)", icon: "⇆", sections: [
  { kind: "fixed", config: "network", section: "wan", title: "WAN (IPv4)",
    fields: [
      F.select("proto", "Connection type", [["dhcp","DHCP"],["pppoe","PPPoE"],["static","Static"]]),
      F.bool("disabled", "Disabled", { options: YESNO }),
      F.text("hostname", "DHCP client hostname"),
      F.number("mtu", "MTU"),
      F.bool("peerdns", "Use ISP's DNS servers", { options: YESNO }),
      F.bool("ipv6", "Enable IPv6 on this interface", { options: YESNO }),
      F.text("macaddr", "Clone MAC address", { placeholder: "leave blank for the hardware MAC" }),
      F.text("ipaddr", "Static IP address", { note: "only used when connection type is Static" }),
      F.text("netmask", "Static netmask", { note: "only used when connection type is Static" }),
      F.text("gateway", "Static gateway", { note: "only used when connection type is Static" }),
      F.text("username", "PPPoE username", { note: "only used when connection type is PPPoE" }),
      F.password("password", "PPPoE password", { note: "only used when connection type is PPPoE" }),
      F.text("sendopts", "DHCP options to send", { advanced: true }),
      F.text("reqopts", "DHCP options to request", { advanced: true }),
      F.bool("force_link", "Force link up", { options: YESNO, advanced: true }),
    ]},
  { kind: "fixed", config: "network", section: "wan6", title: "WAN (IPv6)",
    fields: [
      F.select("proto", "Connection type", [["dhcpv6","DHCPv6"],["static","Static"],["none","Disabled"]]),
      F.bool("peerdns", "Use ISP's DNS servers", { options: YESNO }),
      F.select("reqaddress", "Request address", [["try","Try"],["force","Force"],["none","None"]]),
      F.select("reqprefix", "Request prefix", [["auto","Auto"],["no","No"]]),
    ]},
  { kind: "fixed", config: "network", section: "wwan", title: "USB failover WAN",
    note: "A USB dongle/modem used as a backup WAN by Multi-WAN below.",
    fields: [
      F.bool("disabled", "Disabled", { options: YESNO }),
      F.select("proto", "Connection type", [["dhcp","DHCP"],["pppoe","PPPoE"],["static","Static"]]),
      F.bool("defaultroute", "Use as default route", { options: YESNO }),
      F.number("metric", "Route metric"),
      F.text("hostname", "DHCP client hostname", { advanced: true }),
    ]},
]},

{ id: "multiwan", title: "Multi-WAN / Failover", icon: "⥂", sections: [
  { kind: "fixed", config: "mwan3", section: "mode", title: "Multi-WAN",
    fields: [ F.bool("enabled", "Enable Multi-WAN", { options: YESNO }),
              F.bool("host_filtering", "Host filtering", { options: YESNO, advanced: true }) ]},
  { kind: "fixed", config: "mwan3", section: "globals", title: "Multi-WAN global settings", fields: [
      F.number("iface_max","Maximum interfaces", { advanced: true }),
      F.text("mmx_mask","Routing mark mask", { advanced: true }),
      F.bool("sim_pin_mgmt","SIM PIN management", { options: YESNO, advanced: true }),
    ]},
  { kind: "fixed", config: "mwan3", section: "wan", title: "WAN health check",
    fields: [
      F.bool("enabled", "Track this interface", { options: YESNO }),
      F.list("track_ip", "Ping targets (comma-separated)"),
      F.number("interval", "Check interval (s)"),
      F.number("timeout", "Ping timeout (s)"),
      F.number("down", "Pings failed before marked down"),
      F.number("up", "Pings succeeded before marked up"),
      F.select("reliability", "Targets that must respond", [["1","Any one"],["2","At least 2"]], { advanced: true }),
      F.select("initial_state", "Initial state", [["online","Online"],["offline","Offline"]], { advanced: true }),
    ]},
  { kind: "fixed", config: "mwan3", section: "wwan", title: "USB WAN health check",
    fields: [
      F.bool("enabled", "Track this interface", { options: YESNO }),
      F.list("track_ip", "Ping targets (comma-separated)"),
      F.number("interval", "Check interval (s)"),
      F.number("timeout", "Ping timeout (s)"),
      F.number("down", "Pings failed before marked down"),
      F.number("up", "Pings succeeded before marked up"),
    ]},
  { kind: "list", config: "mwan3", sectionType: "member", title: "Members", idField: ".name", deletable: true, addable: true,
    nameField: ".name",
    columns: [".name","interface","metric","weight"],
    fields: [ F.text(".name","Name (set once, when creating)"), F.text("interface","Interface (wan / wwan)"),
              F.number("metric","Metric"), F.number("weight","Weight") ]},
  { kind: "list", config: "mwan3", sectionType: "policy", title: "Policies", idField: ".name", deletable: true, addable: true,
    nameField: ".name",
    columns: [".name","use_member"],
    fields: [ F.text(".name","Name (set once, when creating)"), F.list("use_member","Members used (comma-separated member names)") ]},
  { kind: "list", config: "mwan3", sectionType: "rule", title: "Routing rules", idField: ".name", deletable: true, addable: true,
    nameField: ".name",
    columns: [".name","use_policy","dest_ip"],
    fields: [ F.text(".name","Name (set once, when creating)"), F.text("use_policy","Policy to use"),
              F.select("family","IP version", [["ipv4","IPv4"],["ipv6","IPv6"]]),
              F.text("dest_ip","Destination (CIDR)") ]},
]},

{ id: "vlans", title: "Networks & VLANs", icon: "⧉", sections: [
  { kind: "list", config: "servicevlans", sectionType: "lanservice", title: "LAN-side services / VLANs",
    idField: ".name", deletable: true, addable: true, nameField: "name",
    columns: [".name","vlan","type","firewall","mesh","disabled"],
    fields: [
      F.text("name","Name (set once, when creating)", { placeholder: "guest20" }),
      F.number("vlan","VLAN ID (2-4094; UniFi needs ≤ 4009)"),
      F.select("type","Mode", [["routed","Routed"],["bridged","Bridged"]]),
      F.select("firewall","Firewall zone", [["trusted","Trusted (can reach the LAN)"],["guest","Guest (isolated)"],["bridge","Bridge"]]),
      F.bool("mesh","Carry on trunk ports (mesh)", { options: YESNO, note: "Must be Yes for the VLAN to reach lan1-4" }),
      F.bool("disabled","Disabled", { options: YESNO }),
    ]},
  { kind: "list", config: "serviceports", sectionType: "port", title: "LAN ports", idField: ".name", deletable: false, addable: false,
    columns: [".name","service","type","tagged"],
    fields: [
      F.readonly(".name","Port"),
      F.select("type","Mode", [["mesh","Trunk (mesh -- carries every mesh-enabled VLAN)"],["access","Access"],["trunk","Trunk (explicit list)"],["none","None"]]),
      F.text("service","Untagged / primary service"),
      F.text("tagged","Explicit tagged VLANs (only used in Trunk mode)", { advanced: true }),
    ]},
  { kind: "list", config: "network", sectionType: "interface", title: "Network interfaces (IP addressing)",
    idField: ".name", deletable: false, addable: false,
    note: "Every interface the router knows about, including custom VLANs -- this is where a VLAN created above gets its actual IP range. Deliberately not addable/deletable here: create or remove the network itself from the VLAN list above, which provisions this automatically. Saving a change here shows the persistent \"Unapplied changes\" banner -- click Reload there (or \"Reload network\" on a row) to actually apply it.",
    extraRowAction: { label: "Reload network", run: () => rpc.call("/juci/network_status", "restart", {}) },
    columns: [".name","proto","ipaddr","netmask","disabled"],
    fields: [
      F.readonly(".name","Interface name"),
      F.select("proto","Type", [["static","Static"],["dhcp","DHCP client"],["dhcpv6","DHCPv6 client"],["none","Unmanaged"],["8021q","VLAN (802.1q)"]]),
      F.bool("disabled","Disabled", { options: YESNO }),
      F.text("ipaddr","IPv4 address"),
      F.text("netmask","IPv4 netmask"),
      F.bool("ipv6","IPv6 enabled", { options: YESNO }),
      F.text("ip6assign","IPv6 prefix size to assign", { advanced: true }),
      F.text("device","Underlying device", { advanced: true }),
      F.bool("igmp_snooping","IGMP snooping", { options: YESNO, advanced: true }),
      F.bool("force_link","Force link up", { options: YESNO, advanced: true }),
    ]},
  { kind: "fixed", config: "network", section: "globals", title: "Network-wide settings", fields: [
      F.bool("packet_steering","Packet steering (spread routing across CPUs)", { options: YESNO }),
      F.text("ula_prefix","IPv6 ULA prefix", { advanced: true }),
    ]},
  { kind: "fixed", config: "network", section: "br0", title: "LAN bridge (br0)", note: "Rarely needs changing.",
    fields: [
      F.bool("igmp_snooping","IGMP snooping", { options: YESNO }),
      F.bool("stp","Spanning tree", { options: YESNO, advanced: true }),
      F.number("priority","Bridge priority", { advanced: true }),
      F.number("forward_delay","Forward delay (s)", { advanced: true }),
      F.number("hello_time","Hello time (s)", { advanced: true }),
    ]},
]},

{ id: "dhcpdns", title: "DHCP & DNS", icon: "⌘", sections: [
  { kind: "list", config: "dhcp", sectionType: "dhcp", title: "DHCP pools (one per network, including custom VLANs)",
    idField: ".name", deletable: false, addable: false,
    note: "Pools are created automatically when a network/VLAN is created on the Networks & VLANs page -- if a VLAN you added doesn't have a pool here, that's the bug (the VLAN's auto-provisioning didn't create one, or created it disabled).",
    columns: [".name","interface","dhcpv4","start","limit"],
    fields: [
      F.readonly(".name","Pool name"),
      F.text("interface","Interface"),
      F.select("dhcpv4", "IPv4", [["server","Server"],["disabled","Disabled"]]),
      F.select("dhcpv6", "IPv6", [["server","Server"],["relay","Relay"],["disabled","Disabled"]]),
      F.text("start", "Start of range (offset or address)"),
      F.number("limit", "Number of leases"),
      F.text("leasetime", "Lease time", { placeholder: "12h" }),
      F.list("dhcp_option", "Extra DHCP options (comma-separated, e.g. 6,8.8.8.8,1.1.1.1)"),
      F.select("ra", "Router advertisements", [["server","Server"],["relay","Relay"],["disabled","Disabled"]], { advanced: true }),
      F.select("ra_management", "RA managed mode", [["0","Assisted"],["1","Managed, no M/O"],["2","Managed"]], { advanced: true }),
      F.bool("ra_slaac", "SLAAC", { options: YESNO, advanced: true }),
      F.bool("ra_offlink", "RA off-link", { options: YESNO, advanced: true }),
      F.bool("force", "Force (serve DHCP even if a server is seen upstream)", { options: YESNO, advanced: true }),
    ]},
  { kind: "fixedByType", config: "dhcp", sectionType: "dnsmasq", title: "DNS resolver (dnsmasq)",
    fields: [
      F.text("domain", "Local domain"),
      F.text("local", "Local DNS zone", { placeholder: "/lan/" }),
      F.bool("authoritative", "Authoritative for this network", { options: YESNO }),
      F.bool("rebind_protection", "DNS rebind protection", { options: YESNO }),
      F.bool("rebind_localhost", "Allow rebind to localhost", { options: YESNO, advanced: true }),
      F.bool("domainneeded", "Require a domain for forwarded queries", { options: YESNO, advanced: true }),
      F.bool("boguspriv", "Filter private-range reverse lookups upstream", { options: YESNO, advanced: true }),
      F.bool("filterwin2k", "Filter Windows NetBIOS junk queries", { options: YESNO, advanced: true }),
      F.bool("localise_queries", "Localise queries", { options: YESNO, advanced: true }),
      F.number("cachesize", "Cache size (entries)"),
      F.bool("readethers", "Read /etc/ethers", { options: YESNO, advanced: true }),
      F.list("notinterface", "Interfaces to not listen on", { advanced: true }),
    ]},
  { kind: "fixed", config: "dhcp", section: "odhcpd", title: "IPv6 DHCP/RA daemon (odhcpd)", fields: [
      F.bool("maindhcp", "Act as the main DHCP daemon", { options: YESNO }),
      F.number("loglevel", "Log level", { advanced: true }),
    ]},
  { kind: "list", config: "dhcp", sectionType: "host", title: "Static DHCP reservations", idField: ".name",
    deletable: true, addable: true, columns: ["name","mac","ip"],
    note: "No reservations exist on this router yet, so this list is built from standard OpenWrt syntax rather than copied from a live example here -- double check the first one you add.",
    fields: [ F.text("name","Device name"), F.text("mac","MAC address"), F.text("ip","Reserved IP"),
              F.text("leasetime","Lease time", { advanced: true, placeholder: "12h" }) ]},
]},

{ id: "firewall", title: "Firewall", icon: "▤", sections: [
  { kind: "fixedByType", config: "firewall", sectionType: "defaults", title: "Global defaults", fields: [
      F.select("input","Default input policy", [["ACCEPT","Accept"],["REJECT","Reject"],["DROP","Drop"]]),
      F.select("output","Default output policy", [["ACCEPT","Accept"],["REJECT","Reject"],["DROP","Drop"]]),
      F.select("forward","Default forward policy", [["ACCEPT","Accept"],["REJECT","Reject"],["DROP","Drop"]]),
      F.bool("syn_flood","SYN flood protection", { options: YESNO }),
      F.bool("drop_invalid","Drop invalid packets", { options: YESNO }),
      F.bool("flow_offloading","Hardware flow offloading", { options: YESNO, advanced: true }),
      F.bool("flow_offloading_hw","Hardware flow offloading (HW)", { options: YESNO, advanced: true }),
    ]},
  { kind: "fixed", config: "firewall", section: "settings", title: "Global settings", fields: [
      F.bool("disabled","Firewall disabled", { options: YESNO }),
      F.bool("nat_enabled","NAT enabled", { options: YESNO }),
      F.bool("ping_wan","Respond to ping on WAN", { options: YESNO }),
      F.bool("stealth_mode","Stealth mode (drop instead of reject on WAN)", { options: YESNO, advanced: true }),
    ]},
  { kind: "list", config: "firewall", sectionType: "forwarding", title: "Forwardings (which zones may reach which)",
    idField: ".name", deletable: true, addable: true,
    columns: ["src","dest"],
    fields: [ F.text("src","From zone"), F.text("dest","To zone") ]},
  { kind: "list", config: "firewall", sectionType: "zone", title: "Zones", idField: ".name", deletable: false, addable: false,
    columns: ["name","network","input","output","forward"],
    fields: [
      F.readonly("name","Zone name"),
      F.list("network","Networks in this zone"),
      F.select("input","Input policy", [["ACCEPT","Accept"],["REJECT","Reject"],["DROP","Drop"]]),
      F.select("output","Output policy", [["ACCEPT","Accept"],["REJECT","Reject"],["DROP","Drop"]]),
      F.select("forward","Forward policy", [["ACCEPT","Accept"],["REJECT","Reject"],["DROP","Drop"]]),
      F.bool("masq","Masquerade (NAT)", { options: YESNO }),
    ]},
  { kind: "list", config: "firewall", sectionType: "rule", title: "Rules (every rule, including ones the stock UI hides)",
    idField: ".name", deletable: true, addable: true,
    columns: ["name","src","dest","proto","dest_port","target","enabled"],
    fields: [
      F.text("name","Name"),
      F.bool("enabled","Enabled", { options: YESNO }),
      F.text("src","Source zone"),
      F.text("dest","Destination zone", { note: "leave blank for any" }),
      F.text("proto","Protocol", { placeholder: "tcp / udp / icmp / tcpudp" }),
      F.text("src_ip","Source IP/CIDR", { advanced: true }),
      F.text("src_port","Source port", { advanced: true }),
      F.text("dest_ip","Destination IP/CIDR", { advanced: true }),
      F.text("dest_port","Destination port"),
      F.select("target","Action", [["ACCEPT","Accept"],["REJECT","Reject"],["DROP","Drop"]]),
      F.bool("log","Log matches", { options: YESNO, advanced: true }),
      F.bool("juci_hide","Hidden in the stock web UI", { options: YESNO, advanced: true,
        note: "Only affects the vendor UI's display -- has no effect here." }),
    ]},
  { kind: "list", config: "firewall", sectionType: "redirect", title: "Port forwarding", idField: "name",
    deletable: true, addable: true,
    columns: ["name","src_dport","dest_ip","dest_port","proto","enabled"],
    fields: [
      F.text("name","Name"),
      F.bool("enabled","Enabled", { options: YESNO }),
      F.text("src","Source zone", { placeholder: "wan" }),
      F.text("src_dport","External port"),
      F.text("dest","Destination zone", { placeholder: "lan" }),
      F.text("dest_ip","Destination IP"),
      F.text("dest_port","Internal port"),
      F.text("proto","Protocol", { placeholder: "tcp / udp / tcpudp" }),
      F.bool("reflection","NAT loopback (reflection)", { options: YESNO, advanced: true }),
    ]},
  { kind: "fixed", config: "dmz", section: "dmzhost", title: "DMZ host",
    fields: [ F.bool("enabled","Enable DMZ", { options: YESNO }),
              F.text("dest_ip","DMZ host IP address", { note: "appears once DMZ has been enabled and saved at least once" }) ]},
]},

{ id: "ratelimit", title: "Rate Limiting", icon: "⌁", sections: [
  ...["lan","guest","video"].map((n) => ({
    kind: "fixed", config: "ratelimit", section: n, title: "Rate limit: " + n,
    fields: [ F.number("download","Download limit (kbit/s, 0 = unlimited)"),
              F.number("upload","Upload limit (kbit/s, 0 = unlimited)") ],
  })),
]},

{ id: "qos", title: "QoS (Smart Queue)", icon: "≡", sections: [
  { kind: "fixed", config: "sqm", section: "wan", title: "WAN queue",
    fields: [
      F.bool("enabled","Enable SQM", { options: YESNO }),
      F.number("download","Download rate (kbit/s)"),
      F.number("upload","Upload rate (kbit/s)"),
      F.select("qdisc","Queue discipline", [["cake","cake"],["fq_codel","fq_codel"]]),
      F.select("egress_ecn","Egress ECN", [["ECN","On"],["NOECN","Off"]], { advanced: true }),
      F.select("ingress_ecn","Ingress ECN", [["ECN","On"],["NOECN","Off"]], { advanced: true }),
      F.select("linklayer","Link layer", [["none","None"],["ethernet","Ethernet"],["atm","ATM"]], { advanced: true }),
    ]},
]},

{ id: "ddns", title: "DDNS", icon: "⌂", sections: [
  { kind: "fixed", config: "ddns", section: "global", title: "Dynamic DNS",
    note: "Only the global defaults exist on this router -- no per-domain DDNS service is configured yet. Add one from the Advanced tab (/uci add, config=ddns, type=service) if you need it; the standard fields are lookup_host, service_name, username, password, domain, interface.",
    fields: [ F.text("ip_network","Interface to watch", { placeholder: "wan" }),
              F.number("ddns_loglines","Log lines to keep", { advanced: true }),
              F.bool("upd_privateip","Update with private IPs", { options: YESNO, advanced: true }) ]},
]},

{ id: "snmp", title: "SNMP", icon: "⌘", sections: [
  { kind: "fixed", config: "snmpd", section: "general", title: "SNMP service", fields: [
      F.bool("enabled","Enable SNMP", { options: YESNO }) ]},
  { kind: "fixedByType", config: "snmpd", sectionType: "system", title: "System info", fields: [
      F.bool("enabled","Enable system info reporting", { options: YESNO }),
      F.password("read_community","Read community string"),
      F.text("sysName","System name"),
      F.text("sysLocation","Location"),
      F.text("sysContact","Contact"),
      F.readonly("sysDescr","Description"),
    ]},
  { kind: "fixedByType", config: "snmpd", sectionType: "agent", title: "Agent", fields: [
      F.text("agentaddress","Listen address(es)", { placeholder: "UDP:161,UDP6:161" }),
      F.bool("allow_snmp_communication","Allow SNMP traffic through the firewall", { options: YESNO }),
    ]},
  { kind: "fixedByType", config: "snmpd", sectionType: "agentx", title: "AgentX socket", fields: [
      F.text("agentxsocket","Socket path", { advanced: true }),
    ]},
]},

{ id: "vpn", title: "VPN", icon: "⇄", sections: [
  { kind: "fixed", config: "tailscalevpn", section: "user", title: "Tailscale",
    note: "These fields are reverse-engineered from the stock UI's own JS bindings, not read off a working live example -- none of them have ever been set on this router, so double-check behavior after changing one.",
    fields: [
      F.bool("enabled","Enable Tailscale", { options: YESNO }),
      F.text("name","Device name on your tailnet", { advanced: true }),
      F.number("port","Listen port (separate from the daemon port below)", { advanced: true }),
      F.bool("exit_node","Advertise this router as an exit node", { options: YESNO,
        note: "Other devices on your tailnet could then route all their internet traffic through this router." }),
      F.list("exit_services","Services to expose if advertising as an exit node", { advanced: true }),
      F.text("remote_exit_node","Remote exit node to route through",
        { note: "⚠ Likely related to the outage you had earlier -- accepting routes/an exit node from elsewhere on your tailnet broke local internet access last time. Leave blank unless you specifically want this router's own traffic sent through another tailnet node, and watch local connectivity closely after setting it." }),
      F.list("services","Subnet routes this node offers to the tailnet", { advanced: true }),
    ]},
  { kind: "fixed", config: "tailscale", section: "settings", title: "Tailscale daemon settings", fields: [
      F.number("port","Listen port"),
      F.select("fw_mode","Firewall backend", [["nftables","nftables"],["iptables","iptables"]], { advanced: true }),
      F.bool("log_stdout","Log to stdout", { options: YESNO, advanced: true }),
      F.bool("log_stderr","Log to stderr", { options: YESNO, advanced: true }),
    ]},
  { kind: "fixed", config: "wgvpn", section: "global", title: "WireGuard",
    note: "No WireGuard interface is configured on this router -- only the master enable flag exists. Interface/peer field names below follow standard OpenWrt WireGuard UCI syntax and are unverified against this firmware's actual config schema; add one from the Advanced tab and check the result before relying on it.",
    fields: [ F.bool("enabled","Enable WireGuard", { options: YESNO }) ]},
]},

{ id: "system", title: "System", icon: "⚙", sections: [
  { kind: "fixedByType", config: "system", sectionType: "system", title: "Identity & logging", fields: [
      F.text("hostname","Hostname"),
      F.readonly("timezone","Timezone string"),
      F.text("zonename","Timezone name", { placeholder: "Europe/London" }),
      F.select("log_proto","Remote log protocol", [["udp","UDP"],["tcp","TCP"]], { advanced: true }),
      F.number("log_size","Local log size (KB)", { advanced: true }),
      F.number("log_port","Remote log port", { advanced: true }),
    ]},
  { kind: "fixed", config: "system", section: "ntp", title: "NTP", fields: [
      F.bool("enable_server","Act as an NTP server for the LAN", { options: YESNO }),
      F.list("server","NTP servers (comma-separated)"),
    ]},
  { kind: "custom", title: "Power & reset", render: renderSystemActions },
]},

{ id: "advanced", title: "Advanced / API", icon: "⌨", sections: [
  { kind: "custom", title: "", render: renderAdvanced },
]},

];
