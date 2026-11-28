import fs from "node:fs";
import path from "node:path";

const pkg = JSON.parse(fs.readFileSync(path.resolve("package.json"), "utf8"));
const versionName = String(pkg.version || "0.9.3").trim();
const parts = versionName.split(".").map((n) => parseInt(n, 10) || 0);
const versionCode = (parts[0] || 0) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);

// 1. Patch android/app/build.gradle so Android reports exact versionName & versionCode
const gradlePath = path.resolve("android/app/build.gradle");
if (fs.existsSync(gradlePath)) {
  let gradle = fs.readFileSync(gradlePath, "utf8");
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);
  fs.writeFileSync(gradlePath, gradle, "utf8");
  console.log(`==> Patched android/app/build.gradle -> versionName "${versionName}", versionCode ${versionCode}`);
}

// 2. Patch AndroidManifest.xml permissions (including GPS location) & Share-to-Cali intent filters
const manifestPath = path.resolve("android/app/src/main/AndroidManifest.xml");
if (!fs.existsSync(manifestPath)) {
  console.error("AndroidManifest.xml not found at", manifestPath);
  process.exit(1);
}
let xml = fs.readFileSync(manifestPath, "utf8");
const perms = [
  "android.permission.INTERNET",
  "android.permission.ACCESS_NETWORK_STATE",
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
  if (!xml.includes(p)) {
    xml = xml.replace("<application", `    <uses-permission android:name="${p}" />\n    <application`);
  }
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
