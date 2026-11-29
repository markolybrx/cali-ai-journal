import fs from "node:fs";
import path from "node:path";

const CALI_LAN_JAVA = "package com.cali.companion;\n\nimport android.content.Context;\nimport android.net.ConnectivityManager;\nimport android.net.NetworkCapabilities;\nimport android.net.wifi.WifiInfo;\nimport android.net.wifi.WifiManager;\nimport android.net.nsd.NsdManager;\nimport android.net.nsd.NsdServiceInfo;\nimport com.getcapacitor.JSArray;\nimport com.getcapacitor.JSObject;\nimport com.getcapacitor.Plugin;\nimport com.getcapacitor.PluginCall;\nimport com.getcapacitor.PluginMethod;\nimport com.getcapacitor.annotation.CapacitorPlugin;\nimport java.net.DatagramPacket;\nimport java.net.DatagramSocket;\nimport java.net.InetAddress;\nimport java.net.InetSocketAddress;\nimport java.net.Socket;\nimport java.util.ArrayList;\nimport java.util.List;\nimport java.util.Map;\nimport java.util.concurrent.ConcurrentHashMap;\nimport java.util.concurrent.ExecutorService;\nimport java.util.concurrent.Executors;\nimport java.util.concurrent.TimeUnit;\n\n@CapacitorPlugin(name = \"CaliLan\")\npublic class CaliLanPlugin extends Plugin {\n\n    private String intToIp(int ip) {\n        return (ip & 0xFF) + \".\" + ((ip >> 8) & 0xFF) + \".\" + ((ip >> 16) & 0xFF) + \".\" + ((ip >> 24) & 0xFF);\n    }\n\n    @PluginMethod\n    public void getWifiInfo(PluginCall call) {\n        JSObject out = new JSObject();\n        try {\n            Context ctx = getContext().getApplicationContext();\n            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(Context.CONNECTIVITY_SERVICE);\n            boolean wifiActive = false;\n            if (cm != null && cm.getActiveNetwork() != null) {\n                NetworkCapabilities caps = cm.getNetworkCapabilities(cm.getActiveNetwork());\n                wifiActive = caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);\n            }\n            WifiManager wm = (WifiManager) ctx.getSystemService(Context.WIFI_SERVICE);\n            out.put(\"connected\", wifiActive);\n            if (wm != null) {\n                WifiInfo info = wm.getConnectionInfo();\n                if (info != null) {\n                    String rawSsid = info.getSSID();\n                    if (rawSsid != null) rawSsid = rawSsid.replaceAll(\"^\\\"|\\\"$\", \"\");\n                    if (rawSsid == null || rawSsid.equals(\"<unknown ssid>\") || rawSsid.isEmpty()) {\n                        out.put(\"ssid\", wifiActive ? \"Connected (enable Location for SSID)\" : null);\n                    } else {\n                        out.put(\"ssid\", rawSsid);\n                    }\n                    int ipInt = info.getIpAddress();\n                    if (ipInt != 0) {\n                        String ipStr = intToIp(ipInt);\n                        out.put(\"ip\", ipStr);\n                        int lastDot = ipStr.lastIndexOf(\".\");\n                        if (lastDot > 0) out.put(\"subnet\", ipStr.substring(0, lastDot));\n                    }\n                    out.put(\"linkSpeedMbps\", info.getLinkSpeed());\n                    out.put(\"rssiDbm\", info.getRssi());\n                    out.put(\"frequencyMhz\", info.getFrequency());\n                }\n                if (wm.getDhcpInfo() != null && wm.getDhcpInfo().gateway != 0) {\n                    out.put(\"gateway\", intToIp(wm.getDhcpInfo().gateway));\n                }\n            }\n            call.resolve(out);\n        } catch (Exception e) {\n            out.put(\"error\", e.getMessage());\n            call.resolve(out);\n        }\n    }\n\n    @PluginMethod\n    public void scanLan(PluginCall call) {\n        int timeoutMs = call.getInt(\"timeoutMs\", 2400);\n        new Thread(() -> {\n            Context ctx = getContext().getApplicationContext();\n            WifiManager wm = (WifiManager) ctx.getSystemService(Context.WIFI_SERVICE);\n            WifiManager.MulticastLock mLock = null;\n            Map<String, JSObject> found = new ConcurrentHashMap<>();\n            try {\n                if (wm == null || wm.getConnectionInfo() == null || wm.getConnectionInfo().getIpAddress() == 0) {\n                    JSObject empty = new JSObject();\n                    empty.put(\"devices\", new JSArray());\n                    empty.put(\"note\", \"Not connected to a local Wi-Fi subnet.\");\n                    call.resolve(empty);\n                    return;\n                }\n                String myIp = intToIp(wm.getConnectionInfo().getIpAddress());\n                String gwIp = wm.getDhcpInfo() != null && wm.getDhcpInfo().gateway != 0 ? intToIp(wm.getDhcpInfo().gateway) : \"\";\n                String prefix = myIp.substring(0, myIp.lastIndexOf(\".\"));\n\n                // 1. mDNS Discovery for Cast, Smart TV, Home Assistant, HTTP & Printers\n                NsdManager nsd = (NsdManager) ctx.getSystemService(Context.NSD_SERVICE);\n                List<NsdManager.DiscoveryListener> listeners = new ArrayList<>();\n                String[] serviceTypes = new String[] { \"_googlecast._tcp.\", \"_http._tcp.\", \"_home-assistant._tcp.\", \"_airplay._tcp.\", \"_ipp._tcp.\" };\n                try {\n                    mLock = wm.createMulticastLock(\"cali_lan_lock\");\n                    mLock.setReferenceCounted(true);\n                    mLock.acquire();\n                } catch (Exception ignored) {}\n\n                if (nsd != null) {\n                    for (String st : serviceTypes) {\n                        NsdManager.DiscoveryListener dl = new NsdManager.DiscoveryListener() {\n                            @Override public void onDiscoveryStarted(String regType) {}\n                            @Override public void onServiceFound(NsdServiceInfo info) {\n                                try {\n                                    nsd.resolveService(info, new NsdManager.ResolveListener() {\n                                        @Override public void onResolveFailed(NsdServiceInfo si, int code) {}\n                                        @Override public void onServiceResolved(NsdServiceInfo si) {\n                                            if (si.getHost() != null) {\n                                                String hostIp = si.getHost().getHostAddress();\n                                                JSObject dev = new JSObject();\n                                                dev.put(\"ip\", hostIp);\n                                                dev.put(\"name\", si.getServiceName());\n                                                dev.put(\"service\", si.getServiceType());\n                                                dev.put(\"port\", si.getPort());\n                                                dev.put(\"source\", \"mDNS\");\n                                                found.put(hostIp, dev);\n                                            }\n                                        }\n                                    });\n                                } catch (Exception ignored) {}\n                            }\n                            @Override public void onServiceLost(NsdServiceInfo info) {}\n                            @Override public void onDiscoveryStopped(String s) {}\n                            @Override public void onStartDiscoveryFailed(String s, int c) {}\n                            @Override public void onStopDiscoveryFailed(String s, int c) {}\n                        };\n                        try { nsd.discoverServices(st, NsdManager.PROTOCOL_DNS_SD, dl); listeners.add(dl); } catch (Exception ignored) {}\n                    }\n                }\n\n                // 2. Fast concurrent local subnet reachability + common port probe\n                ExecutorService pool = Executors.newFixedThreadPool(48);\n                int[] quickPorts = new int[] { 80, 443, 8008, 8080, 8123, 5555, 22 };\n                for (int i = 1; i <= 254; i++) {\n                    final String targetIp = prefix + \".\" + i;\n                    pool.execute(() -> {\n                        try {\n                            InetAddress addr = InetAddress.getByName(targetIp);\n                            boolean reachable = addr.isReachable(180);\n                            int openPort = 0;\n                            if (!reachable) {\n                                for (int p : quickPorts) {\n                                    try (Socket s = new Socket()) {\n                                        s.connect(new InetSocketAddress(targetIp, p), 110);\n                                        reachable = true; openPort = p; break;\n                                    } catch (Exception ignored) {}\n                                }\n                            }\n                            if (reachable && !found.containsKey(targetIp)) {\n                                JSObject dev = new JSObject();\n                                String host = addr.getHostName();\n                                String label = targetIp.equals(myIp) ? \"This Android Phone\" : (targetIp.equals(gwIp) ? \"Wi-Fi Router / Gateway\" : (host != null && !host.equals(targetIp) ? host : \"LAN Device\"));\n                                dev.put(\"ip\", targetIp);\n                                dev.put(\"name\", label);\n                                dev.put(\"service\", openPort > 0 ? (\"tcp:\" + openPort) : \"lan\");\n                                dev.put(\"port\", openPort);\n                                dev.put(\"source\", \"subnet\");\n                                found.put(targetIp, dev);\n                            }\n                        } catch (Exception ignored) {}\n                    });\n                }\n                pool.shutdown();\n                pool.awaitTermination(Math.max(1500, timeoutMs), TimeUnit.MILLISECONDS);\n                pool.shutdownNow();\n\n                if (nsd != null) {\n                    for (NsdManager.DiscoveryListener dl : listeners) {\n                        try { nsd.stopServiceDiscovery(dl); } catch (Exception ignored) {}\n                    }\n                }\n                JSArray arr = new JSArray();\n                for (JSObject d : found.values()) arr.put(d);\n                JSObject res = new JSObject();\n                res.put(\"devices\", arr);\n                res.put(\"count\", arr.length());\n                res.put(\"myIp\", myIp);\n                res.put(\"gateway\", gwIp);\n                call.resolve(res);\n            } catch (Exception e) {\n                call.reject(\"LAN scan error: \" + e.getMessage());\n            } finally {\n                if (mLock != null && mLock.isHeld()) { try { mLock.release(); } catch (Exception ignored) {} }\n            }\n        }).start();\n    }\n\n    @PluginMethod\n    public void wakeOnLan(PluginCall call) {\n        String macStr = call.getString(\"mac\", \"\");\n        String broadcast = call.getString(\"broadcast\", \"255.255.255.255\");\n        try {\n            String[] hex = macStr.split(\"[:\\\\-]\");\n            if (hex.length != 6) { call.reject(\"Invalid MAC address format (expected AA:BB:CC:DD:EE:FF)\"); return; }\n            byte[] macBytes = new byte[6];\n            for (int i = 0; i < 6; i++) macBytes[i] = (byte) Integer.parseInt(hex[i], 16);\n            byte[] packetBytes = new byte[6 + 16 * 6];\n            for (int i = 0; i < 6; i++) packetBytes[i] = (byte) 0xFF;\n            for (int i = 6; i < packetBytes.length; i += 6) System.arraycopy(macBytes, 0, packetBytes, i, 6);\n            InetAddress addr = InetAddress.getByName(broadcast);\n            DatagramPacket packet = new DatagramPacket(packetBytes, packetBytes.length, addr, 9);\n            try (DatagramSocket socket = new DatagramSocket()) {\n                socket.setBroadcast(true);\n                socket.send(packet);\n            }\n            JSObject res = new JSObject();\n            res.put(\"ok\", true);\n            res.put(\"mac\", macStr);\n            call.resolve(res);\n        } catch (Exception e) {\n            call.reject(\"Wake-on-LAN failed: \" + e.getMessage());\n        }\n    }\n}\n";

const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
const versionName = String(pkg.version || "0.9.4").trim();
const parts = versionName.split(".").map((n) => parseInt(n, 10) || 0);
const versionCode = (parts[0] || 0) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);

// 1. Patch android/app/build.gradle (exact versionName/versionCode + Option A Release Signing)
const gradlePath = path.resolve("android/app/build.gradle");
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, "utf8");
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);
  if (!gradle.includes("signingConfigs")) {
    gradle = gradle.replace(
      /(buildTypes\s*\{\s*release\s*\{)/,
      '$1\n            if (System.getenv("CALI_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }'
    );
    const signingBlock = [
      "    signingConfigs {",
      "        release {",
      "            if (System.getenv(\"CALI_KEYSTORE_PATH\")) {",
      "                storeFile file(System.getenv(\"CALI_KEYSTORE_PATH\"))",
      "                storePassword System.getenv(\"CALI_KEYSTORE_PASSWORD\")",
      "                keyAlias System.getenv(\"CALI_KEY_ALIAS\")",
      "                keyPassword System.getenv(\"CALI_KEY_PASSWORD\")",
      "            }",
      "        }",
      "    }",
      "    buildTypes {"
    ].join("\n");
    gradle = gradle.replace(/^[ \t]*buildTypes\s*\{/m, signingBlock);
  }
  fs.writeFileSync(gradlePath, gradle, "utf8");
  console.log(`==> Patched build.gradle -> v${versionName} (code ${versionCode}) + Release Signing`);
}

// 2. Inject CaliLanPlugin.java and register inside MainActivity.java
const javaPkgDir = path.resolve("android/app/src/main/java/com/cali/companion");
fs.mkdirSync(javaPkgDir, { recursive: true });
fs.writeFileSync(path.join(javaPkgDir, "CaliLanPlugin.java"), CALI_LAN_JAVA, "utf8");
const mainActPath = path.join(javaPkgDir, "MainActivity.java");
const mainActCode = [
  "package com.cali.companion;",
  "",
  "import android.os.Bundle;",
  "import com.getcapacitor.BridgeActivity;",
  "",
  "public class MainActivity extends BridgeActivity {",
  "    @Override",
  "    public void onCreate(Bundle savedInstanceState) {",
  "        registerPlugin(CaliLanPlugin.class);",
  "        super.onCreate(savedInstanceState);",
  "    }",
  "}"
].join("\n") + "\n";
fs.writeFileSync(mainActPath, mainActCode, "utf8");
console.log("==> Injected CaliLanPlugin.java and registered in MainActivity.java.");

// 3. Patch AndroidManifest.xml permissions & Share-to-Cali filters
const manifestPath = path.resolve("android/app/src/main/AndroidManifest.xml");
if (!fs.existsSync(manifestPath)) { console.error("AndroidManifest.xml missing"); process.exit(1); }
let xml = fs.readFileSync(manifestPath, "utf8");
const perms = [
  "android.permission.INTERNET",
  "android.permission.ACCESS_NETWORK_STATE",
  "android.permission.ACCESS_WIFI_STATE",
  "android.permission.CHANGE_WIFI_MULTICAST_STATE",
  "android.permission.ACCESS_COARSE_LOCATION",
  "android.permission.ACCESS_FINE_LOCATION",
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.CAMERA",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.VIBRATE",
  "android.permission.WAKE_LOCK"
];
for (const p of perms) {
  if (!xml.includes(p)) xml = xml.replace("<application", `    <uses-permission android:name="${p}" />\n    <application`);
}
if (!xml.includes("android:usesCleartextTraffic")) {
  xml = xml.replace("<application", "<application android:usesCleartextTraffic=\"true\"");
}
if (!xml.includes("android.intent.action.SEND")) {
  const shareFilter = [
    "            <intent-filter>",
    "                <action android:name=\"android.intent.action.SEND\" />",
    "                <category android:name=\"android.intent.category.DEFAULT\" />",
    "                <data android:mimeType=\"text/plain\" />",
    "            </intent-filter>",
    "            <intent-filter>",
    "                <action android:name=\"android.intent.action.SEND\" />",
    "                <category android:name=\"android.intent.category.DEFAULT\" />",
    "                <data android:mimeType=\"image/*\" />",
    "            </intent-filter>"
  ].join("\n");
  xml = xml.replace("</activity>", `${shareFilter}\n        </activity>`);
}
fs.writeFileSync(manifestPath, xml, "utf8");
console.log("==> Patched AndroidManifest.xml cleanly.");
