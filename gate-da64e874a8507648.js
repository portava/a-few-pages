(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const config = JSON.parse($('#config').textContent);
  const form = $('#lock'), input = $('#pass'), submit = $('#submit'), error = $('#error');
  const choice = $('#choice');
  const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));
  let released = false;
  // Never save the credential, response, or decrypted content in browser storage.
  addEventListener('pagehide', () => {
    input.value = '';
    if (released) {
      document.querySelector('video')?.pause();
      document.documentElement.hidden = true;
    }
  });
  addEventListener('pageshow', e => {
    if (e.persisted && released) location.reload();
  });

  async function request(url, options, timeout) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, { ...options, credentials: 'omit', cache: 'no-store',
        signal: controller.signal, referrerPolicy: 'no-referrer', redirect: 'error' });
      if (!res.ok) throw Error('Unavailable');
      return await res.arrayBuffer();
    } finally { clearTimeout(timer); }
  }
  const parse = bytes => JSON.parse(new TextDecoder().decode(bytes));
  async function unseal(key, name) {
    const bytes = new Uint8Array(await request(config[name], {}, name === 'film' ? 60000 : 20000));
    return crypto.subtle.decrypt({
      name:'AES-GCM', iv:bytes.subarray(0,12), additionalData:new TextEncoder().encode(name)
    }, key, bytes.subarray(12));
  }
  function asURL(bytes, type) {
    const link = URL.createObjectURL(new Blob([bytes], {type}));
    addEventListener('pagehide', () => URL.revokeObjectURL(link), {once:true});
    return link;
  }
  function read(bundle, lang, clip, visit) {
    const {letter,ui} = bundle[lang];
    const template = document.createElement('template');
    template.innerHTML = bundle.markup;
    const body = template.content;
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for(let node; (node = walker.nextNode());) {
      const text = node.data.trim();
      if (Object.hasOwn(ui,text)) node.data = node.data.replace(text,ui[text]);
    }
    body.querySelectorAll('[aria-label]').forEach(el => {
      const label = el.getAttribute('aria-label');
      if (Object.hasOwn(ui,label)) el.setAttribute('aria-label',ui[label]);
    });
    body.querySelector('video').poster = 'data:image/jpeg;base64,' + bundle.poster;
    document.documentElement.lang = lang;
    $('#paper').textContent = bundle.css;
    document.body.className = 'home';
    document.body.replaceChildren(body);
    // Keep play() inside the language button's own click for mobile audio.
    const film = $('#openingFilm');
    if (clip.url) {
      film.src = clip.url;
      clip.playback = film.play().then(() => true, () => false);
    }
    const js = document.createElement('script');
    js.message = {letter,ui,clip,visit};
    js.src = asURL(bundle.script, 'text/javascript');
    js.onload = () => {
      URL.revokeObjectURL(js.src);
      js.remove();
      const title = $('#s0 h1');
      title.tabIndex = -1;
      title.focus({preventScroll:true});
    };
    document.body.append(js);
  }

  input.addEventListener('input', () => { error.textContent = ''; input.removeAttribute('aria-invalid'); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled || released) return;
    submit.disabled = true;
    error.textContent = 'Opening…';
    input.readOnly = true;
    try {
      const data = parse(await request(config.url, {
        method: 'POST', headers:{'Content-Type':'application/json', apikey:config.apikey},
        body:JSON.stringify({passcode:input.value})
      }, 18000));
      input.value = '';
      if (data.status === 'wait') {
        const mins = Math.max(1,Math.ceil(data.seconds/60));
        error.textContent = 'Please try again in '+mins+(mins === 1 ? ' minute.' : ' minutes.');
        return;
      }
      if (data.status === 'denied') {
        input.setAttribute('aria-invalid','true');
        error.textContent = 'Incorrect password. Please try again.';
        return;
      }
      if (data.status !== 'ok') throw Error('Unavailable');
      const visit = data.visit || crypto.randomUUID();
      const key = await crypto.subtle.importKey('raw', decode(data.key), 'AES-GCM', false, ['decrypt']);
      const bundle = parse(await unseal(key, 'message'));
      // The letter still opens on slow networks. The film uses the original seal as a fallback.
      const clip = {url:null, playback:null};
      clip.ready = unseal(key,'film').then(bytes => {
        clip.url = asURL(bytes,'video/mp4');
        return clip.url;
      }).catch(() => null);
      released = true;
      $('#locked').hidden = true;
      choice.hidden = false;
      choice.querySelector('h2').focus({preventScroll:true});
      choice.querySelectorAll('button').forEach(button =>
        button.addEventListener('click', () => read(bundle,button.dataset.lang,clip,visit), {once:true}));
    } catch {
      error.textContent = 'Couldn’t open the message. Check your connection and try again.';
    } finally {
      input.value = '';
      if (!released) {
        input.readOnly = false;
        submit.disabled = false;
        input.focus({preventScroll:true});
      }
    }
  });
})();
