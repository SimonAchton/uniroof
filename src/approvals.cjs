'use strict';
// Which approvals the project manager on a paired computer may answer here, and which stay with the user at this computer. Used by remote-chats.cjs.
// Only what the question itself shows can be judged. A script that is started can hold anything, so this is a net, not a wall; Windows still asks by itself before it gives administrator rights.
const fs = require('node:fs'); const path = require('node:path'); const { within, real } = require('./blocks.cjs');

const WORDS = [
  ['it signs in somewhere or handles a password, key or token', /\b(log-?in|log-?on|sign-?in|passwords?|passwd|passphrase|credentials?|cmdkey|vaultcmd|[\w-]*-credential|convertto-securestring|pscredential|api[-_ ]?keys?|client[-_ ]?secret|secret[-_ ]?key|private[-_ ]?key|(access|auth|bearer|refresh|personal)[-_ ]?token|oauth|keychain|ssh-(keygen|add|copy-id))\b|--token\b|\bgh\s+auth\b|\bgcloud\s+auth\b|\.ssh\b|\bid_(rsa|ed25519)\b|\.(pem|pfx|p12|kdbx)\b|[\\/\s=]\.env\b|\.(npmrc|netrc|git-credentials)\b/],
  ['it may pay for something', /\b(payments?|paypal|stripe|mobilepay|purchases?|buy|billing|credit[-_ ]?cards?|iban|subscriptions?)\b/],
  ['it asks for administrator rights or changes accounts, services or installed programs', /\b(runas|g?sudo|doas|pkexec|psexec\w*|visudo|schtasks|[a-z]+-scheduledtask\w*|[a-z]+-(service|localuser|localgroup\w*|windowsoptionalfeature|windowsfeature|appxpackage)|net1?\s+(user|localgroup|accounts|share|start|stop|use)|sc\s+(create|config|delete|start|stop|failure|sdset)|msiexec|dism|wusa|choco|winget|install-(package|module)|diskpart|format-volume|clear-disk|bcdedit|systemctl|launchctl|dscl|user(add|mod|del)|crontab|administrator privileges|nssm)\b|\bsu\s+(-|root)|\bsc\.exe\b/],
  ['it changes the firewall, the network or security settings', /\b(netsh|[a-z]+-net(firewall|ip|adapter|route|connection|nat)\w*|[a-z]+-(mppreference|mpthreat\w*|acl|bitlocker\w*|tlsciphersuite|processmitigation)|windefend|manage-bde|secedit|auditpol|gpupdate|icacls|cacls|takeown|certutil|certreq|(import|export)-(pfx)?certificate|unblock-file|enablelua|reg\s+(add|delete|import|load|restore|copy)|regedit|hklm|hkey_local_machine|ufw|iptables|nft|pfctl|spctl|csrutil|tccutil|setenforce|security\s+(add|import|set)-\S+)\b|\breg\.exe\s+(add|delete|import|load|restore|copy)\b|\bcert:|currentversion[\\/](run|policies)|[\\/]drivers[\\/]etc[\\/]|start menu[\\/]programs[\\/]startup/],
  ['it hides what it runs', /\b(powershell|pwsh)\b[^\n;|]*\s[-\/]e\w*\s+[a-z0-9+/=]{16,}|frombase64string|\bbase64\s+(-d|-di|--decode)\b|\b(iex|invoke-expression|eval|mshta|regsvr32|rundll32)\b|downloadstring|\[char\]|\|\s*(ba|z|da)?sh\b/],
  ['it touches Uniroof itself or the settings of an AI', /[\\/\s=]\.(claude|codex)\b|\.mcp\.json|claude\.json|\bguests\.json\b|approvals\.log\b|\buniroof_\w+|uniroof(-\w+)*[\\/]resources|(taskkill|stop-process|pkill|killall|\bkill)\b.*\buniroof\b/],
];
const LOOSE = /set-executionpolicy(?![^\n;|&]*-scope[\s:]+process)/; // for one window only it changes nothing on the computer
const SCRIPT = /\.(ps1|psm1|bat|cmd|vbs|wsf|hta|reg|sh|zsh|command|scpt|lnk|url)$/i;
function words(text, own) {
  const plain = String(text).toLowerCase(); const bare = plain.replace(/[`^"']/g, ''); // r"un"as and r`unas are runas
  for (const t of [plain, bare]) { for (const [why, re] of WORDS) if (re.test(t)) return why; if (LOOSE.test(t)) return WORDS[3][0]; if (own.some(d => t.replaceAll('/', '\\').includes(d))) return WORDS[5][0]; } return null;
}
// Why only the user at this computer can answer an open question; null when the project manager may. at: { dirs: folders this chat works in, data: where Uniroof keeps its own things }
function reserved(item, { dirs, data }) {
  if (item.ask !== 'permission') return 'it is a question to the user, not an approval'; if (item.local) return 'it changes the app itself or gives more access'; if (item.wider) return 'it gives the chat more access'; if (item.once === false) return 'it cannot be allowed just once';
  if (!item.detail || !['command', 'files', 'web'].includes(item.does)) return 'it is neither a command nor work on files or a page, so what it does cannot be told'; if (item.cut) return 'it is too long to be shown in full';
  const own = [data.toLowerCase().replaceAll('/', '\\')]; const said = item.does === 'command' || item.does === 'web' || (item.paths || []).some(f => SCRIPT.test(f)) ? words(item.detail, own) : null; if (said) return said;
  if (item.does === 'files') {
    if (!item.paths) return 'it is not known which files it is about'; const places = dirs.filter(Boolean).map(real);
    for (const f of item.paths) { const at = real(path.resolve(item.folder || dirs[0], f)); if (within(at, real(data)) || !places.some(d => within(at, d))) return `${f} is outside the folders of this chat`; if (/(^|[\\/])(\.claude|\.codex|\.mcp\.json)([\\/]|$)/i.test(at)) return WORDS[5][0]; if (/[\\/]\.git([\\/]|$)/i.test(at)) return 'it changes how Git works in that folder'; if (/(^|[\\/])\.(ssh|env|npmrc|netrc)([\\/.]|$)/i.test(at)) return WORDS[0][0]; }
  }
  return null;
}
// One line for each answer, also for those that were refused. If it cannot be written, nothing is answered.
const note = (data, o) => fs.appendFileSync(path.join(data, 'approvals.log'), JSON.stringify({ at: new Date().toISOString(), ...o }) + '\n', { mode: 0o600 });
// The same for every other answer the app takes: who gave it, and how. The user is not held up when it cannot be written.
const tell = (data, o) => { try { note(data, o); } catch (e) { console.error('approvals.log cannot be written:', e.message); } };
module.exports = { reserved, note, tell };
