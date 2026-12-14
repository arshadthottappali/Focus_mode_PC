const params = new URLSearchParams(window.location.search);
const mode = params.get('mode');

if (mode === 'classic') {
  window.location.replace('welcome-classic.html');
} else if (mode === 'sky') {
  window.location.replace('welcome-sky.html');
}

function sendMsg(payload) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(payload, (res) => resolve(res || { ok: false }));
    } catch {
      resolve({ ok: false });
    }
  });
}

const classicBtn = document.getElementById('chooseClassicBtn');
if (classicBtn) {
  classicBtn.addEventListener('click', async () => {
    classicBtn.disabled = true;
    await sendMsg({ type: 'SET_THEME', uiTheme: 'classic', overlayTheme: 'match' });
    window.location.href = 'welcome-classic.html';
  });
}

const skyBtn = document.getElementById('chooseSkyBtn');
if (skyBtn) {
  skyBtn.addEventListener('click', async () => {
    skyBtn.disabled = true;
    await sendMsg({ type: 'SET_THEME', uiTheme: 'sky', overlayTheme: 'match' });
    window.location.href = 'welcome-sky.html';
  });
}
