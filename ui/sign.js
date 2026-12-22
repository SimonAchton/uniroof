'use strict';
api.onEvent(e => { if (e.type === 'sign') document.getElementById('text').textContent = e.text; }); document.getElementById('stop').onclick = () => api.call('hostStop').catch(() => {});
