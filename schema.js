// Reverse-engineered argument schemas for the router's own JUCI call sites,
// extracted from its shipped JS (50-juci-smartrg-*.js, 01-juci.js) by grepping
// real `$rpc.<object>.<method>({...})` invocations. Anything not listed here
// still works through the raw-JSON fallback in the UI -- $list() enumerates
// every object/method but ubus does not expose parameter names, only the
// method names themselves (confirmed live: every signature came back `[]`).
//
// field types: "string" | "number" | "bool" | "json" (free-form textarea)
// field.optional = true means it's left out of the call if blank.

const SCHEMA = {
  "/uci": {
    get: { fields: [
      { name: "config", type: "string", placeholder: "firewall" },
      { name: "section", type: "string", optional: true },
      { name: "option", type: "string", optional: true },
    ], note: "Returns the whole config if section/option are left blank. Unfiltered -- includes juci_hide rows." },
    set: { fields: [
      { name: "config", type: "string", placeholder: "firewall" },
      { name: "section", type: "string" },
      { name: "values", type: "json", placeholder: '{"enabled": "1"}' },
    ]},
    add: { fields: [
      { name: "config", type: "string" },
      { name: "type", type: "string" },
      { name: "name", type: "string", optional: true },
      { name: "values", type: "json", optional: true, placeholder: "{}" },
    ]},
    delete: { fields: [
      { name: "config", type: "string" },
      { name: "section", type: "string", optional: true },
      { name: "option", type: "string", optional: true },
    ], danger: true },
    commits: { fields: [
      { name: "configs", type: "json", placeholder: '[{"config":"firewall"}]' },
    ], note: "Applies pending UCI changes for the listed configs.", danger: true },
    configs: { fields: [] },
  },

  "/juci/smartrg.simple.gui": {
    svlan_add_lan: { fields: [
      { name: "name", type: "string", placeholder: "guest20" },
      { name: "disabled", type: "bool" },
      { name: "typeName", type: "string", placeholder: "routed", note: "routed | bridged" },
      { name: "vlan", type: "number", placeholder: "20" },
      { name: "firewall", type: "string", placeholder: "guest", note: "trusted | guest | bridge" },
      { name: "mesh", type: "bool" },
    ]},
    svlan_del_lan: { fields: [
      { name: "name", type: "string", placeholder: "guest20" },
    ], danger: true },
    dhcp_leases: { fields: [] },
    dhcpv6_leases: { fields: [] },
    dhcpv6_hosts: { fields: [] },
  },

  "/juci/wireless": {
    svlan_ssid_add: { fields: [
      { name: "name", type: "string" },
      { name: "service", type: "string" },
      { name: "mesh", type: "bool" },
      { name: "compatible", type: "string", optional: true },
    ]},
    svlan_ssid_del: { fields: [{ name: "name", type: "string" }], danger: true },
    set_isolation: { fields: [
      { name: "name", type: "string" },
      { name: "value", type: "bool" },
    ]},
    get_isolation: { fields: [{ name: "name", type: "string" }] },
    clients: { fields: [] },
    scan: { fields: [] },
    rescan: { fields: [] },
    countrylist: { fields: [] },
    devices: { fields: [] },
    state: { fields: [] },
  },

  "/juci/smartrg.diagnostics": {
    ping: { fields: [{ name: "host", type: "string", placeholder: "1.1.1.1" }] },
    traceroute: { fields: [{ name: "host", type: "string", placeholder: "1.1.1.1" }] },
  },
  "/juci/diagnostics": {
    ping: { fields: [{ name: "host", type: "string", placeholder: "1.1.1.1" }] },
    traceroute: { fields: [{ name: "host", type: "string", placeholder: "1.1.1.1" }] },
  },

  "/juci/smartrg.system.user": {
    listusers: { fields: [] },
    loggedinuser: { fields: [] },
    setpassword: { fields: [
      { name: "sid", type: "string", note: "leave blank -- filled in with the current session id" },
      { name: "username", type: "string" },
      { name: "password", type: "string" },
      { name: "oldpassword", type: "string" },
    ], danger: true },
    setpasswordhash: { fields: [
      { name: "username", type: "string" },
      { name: "password", type: "string", note: "md5crypt hash, base64-encoded (the UI computes this -- use setpassword instead unless you know what you're doing)" },
      { name: "oldpassword", type: "string" },
    ], danger: true },
  },
  "/juci/system.user": {
    listusers: { fields: [] },
    loggedinuser: { fields: [] },
    setpassword: { fields: [
      { name: "username", type: "string" },
      { name: "password", type: "string" },
      { name: "oldpassword", type: "string" },
    ], danger: true },
  },

  "/juci/system.service": {
    list: { fields: [] },
    status: { fields: [{ name: "name", type: "string" }] },
    start: { fields: [{ name: "name", type: "string" }], danger: true },
    stop: { fields: [{ name: "name", type: "string" }], danger: true },
    enable: { fields: [{ name: "name", type: "string" }] },
    disable: { fields: [{ name: "name", type: "string" }] },
    reload: { fields: [{ name: "name", type: "string", placeholder: "firewall" }] },
  },

  "/system": {
    board: { fields: [] },
    info: { fields: [] },
  },

  "/juci/dashboard": {
    changeTheme: { fields: [{ name: "theme", type: "string", placeholder: "light" }] },
    load: { fields: [] },
  },

  "/juci/smartrg.usp": {
    get: { fields: [{ name: "path", type: "string", placeholder: "Device.DeviceInfo." }] },
    set: { fields: [
      { name: "path", type: "string" },
      { name: "value", type: "string" },
    ], danger: true },
  },

  "/juci/smartrg.sysupgrade": { fields_note: "Firmware operations. Every method here is treated as dangerous." },
};

// Objects/methods that always get the type-to-confirm guard, matched by a
// substring on "object.method" (case-insensitive). The schema-level `danger`
// flag above covers the ones we have real field definitions for; this list
// also covers everything reached through the raw-JSON fallback.
const DANGER_PATTERNS = [
  /reboot/i, /factory[-_]?(reset|default)/i, /unclaim/i,
  /sysupgrade/i, /flash_?firmware/i, /upgrade/i,
  /setpassword/i, /\.delete($|\()/i, /commits/i,
  /mfg[-_]?image/i, /restore/i, /\.stop($|\()/i, /\.start($|\()/i,
];

function isDangerous(object, method) {
  const key = (object + "." + method);
  if (SCHEMA[object] && SCHEMA[object][method] && SCHEMA[object][method].danger) return true;
  return DANGER_PATTERNS.some((re) => re.test(key));
}
