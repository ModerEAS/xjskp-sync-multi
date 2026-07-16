import { spawnSync } from "node:child_process";

const POWERSHELL_ARGS = [
  "-NoProfile",
  "-ExecutionPolicy",
  "Bypass",
  "-Command",
];

export function protectValue(value) {
  const script = [
    "$ErrorActionPreference='Stop'",
    "[Console]::InputEncoding=[Text.Encoding]::UTF8",
    "$plain=[Console]::In.ReadToEnd()",
    "$secure=ConvertTo-SecureString -String $plain -AsPlainText -Force",
    "ConvertFrom-SecureString -SecureString $secure",
  ].join("; ");
  return runPowerShell(script, String(value ?? ""));
}

export function unprotectValue(cipherText) {
  const script = [
    "$ErrorActionPreference='Stop'",
    "[Console]::InputEncoding=[Text.Encoding]::UTF8",
    "$cipher=[Console]::In.ReadToEnd()",
    "$secure=ConvertTo-SecureString -String $cipher",
    "$ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)",
    "try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) } }",
  ].join("; ");
  return runPowerShell(script, String(cipherText ?? ""));
}

function runPowerShell(script, input) {
  const result = spawnSync("powershell", [...POWERSHELL_ARGS, script], {
    input,
    encoding: "utf8",
    env: buildWindowsPowerShellEnv(),
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error((result.stderr || result.stdout || `PowerShell exited ${result.status}`).trim());
  }
  return String(result.stdout ?? "").trim();
}

function buildWindowsPowerShellEnv(baseEnv = process.env) {
  const env = { ...baseEnv };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === "psmodulepath") {
      delete env[key];
    }
  }
  return env;
}
