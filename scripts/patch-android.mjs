import fs from 'node:fs';
import path from 'node:path';

const manifestPath = path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  console.error("AndroidManifest.xml not found at", manifestPath);
  process.exit(1);
}

let xml = fs.readFileSync(manifestPath, 'utf8');

const permissions = [
  "android.permission.INTERNET",
  "android.permission.ACCESS_NETWORK_STATE",
  "android.permission.ACCESS_WIFI_STATE",
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS",
  "android.permission.CAMERA",
  "android.permission.POST_NOTIFICATIONS",
  "android.permission.RECEIVE_BOOT_COMPLETED",
  "android.permission.WAKE_LOCK",
  "android.permission.VIBRATE"
];

const missingPerms = permissions
  .filter((p) => !xml.includes(p))
  .map((p) => `    <uses-permission android:name="${p}" />`)
  .join("\n");

if (missingPerms) {
  xml = xml.replace("</manifest>", `${missingPerms}\n</manifest>`);
}

if (!xml.includes("android:usesCleartextTraffic")) {
  xml = xml.replace("<application", '<application\n        android:usesCleartextTraffic="true"');
}

if (!xml.includes("android.intent.action.SEND")) {
  const shareFilter = [
    "            <intent-filter>",
    '                <action android:name="android.intent.action.SEND" />',
    '                <category android:name="android.intent.category.DEFAULT" />',
    '                <data android:mimeType="text/*" />',
    '                <data android:mimeType="image/*" />',
    "            </intent-filter>"
  ].join("\n");
  xml = xml.replace("</activity>", `${shareFilter}\n        </activity>`);
}

fs.writeFileSync(manifestPath, xml, 'utf8');
console.log("==> Patched AndroidManifest.xml with native permissions & Share-to-Cali intent.");
