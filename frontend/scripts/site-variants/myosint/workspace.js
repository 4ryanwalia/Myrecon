(() => {
  'use strict';
  const header = document.querySelector('.ms-header');
  if (!header) return;
  const nav = header.querySelector('#navLinks');
  const trigger = header.querySelector('#navToggle');
  const groups = [...nav.querySelectorAll('details')];
  function closeMenus(keep) {
    for (const group of groups) if (group !== keep) group.open = false;
  }
  function setMobile(open) {
    nav.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', String(open));
    if (!open) closeMenus();
  }
  trigger.addEventListener('click', () => {
    const open = !nav.classList.contains('open');
    setMobile(open);
    if (open) nav.querySelector('summary, a')?.focus();
  });
  groups.forEach(group => group.addEventListener('toggle', () => {
    if (group.open) closeMenus(group);
  }));
  document.addEventListener('click', e => {
    if (!nav.contains(e.target) && !trigger.contains(e.target)) setMobile(false);
  });
  document.addEventListener('focusin', e => {
    if (!nav.contains(e.target) && !trigger.contains(e.target)) setMobile(false);
    else closeMenus(e.target.closest('details'));
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    const dropdown = groups.find(g => g.open);
    if (dropdown) {
      dropdown.open = false;
      dropdown.querySelector('summary').focus();
    } else if (nav.classList.contains('open')) {
      setMobile(false);
      trigger.focus();
    }
  });
  matchMedia('(max-width: 800px)').addEventListener('change', () => setMobile(false));
  const field = document.querySelector('#queryInput');
  const more = document.querySelector('.ms-more');
  const tabs = document.querySelector('#toolTabs');
  const compact = ['username', 'email', 'deepsearch', 'photo'];
  function choose(mode) {
    const tab = document.getElementById('tab-' + mode);
    if (!field || !tab || !more) return;
    tab.click();
    (mode === 'photo' ? tab : field).focus();
  }
  nav.addEventListener('click', e => {
    const link = e.target.closest('a');
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    setMobile(false);
    if (!field || !more) return;
    if (link.dataset.mode) {
      e.preventDefault();
      choose(link.dataset.mode);
    } else if (link.pathname === '/' && link.hash) {
      document.body.classList.remove('tool-mode');
    }
  });
  // Secret tools can never receive an input from a URL.
  if (!more || !field || !tabs) return;
  const error = document.getElementById('ms-error');
  function clearError() {
    field.removeAttribute('aria-invalid');
    error.hidden = true;
    error.textContent = '';
  }
  function expand(open) {
    more.setAttribute('aria-expanded', String(open));
    tabs.classList.toggle('ms-expanded', open);
  }
  const active = () => tabs.querySelector('[aria-selected="true"]');
  const secondary = () => !compact.includes(active()?.dataset.tool);
  more.addEventListener('click', () => {
    const open = more.getAttribute('aria-expanded') !== 'true';
    expand(open);
    if (open) (secondary() ? active() : tabs.querySelector('[data-tool="domain"]')).focus();
  });
  tabs.addEventListener('keydown', e => {
    if (e.key === 'Escape') { expand(false); more.focus(); }
  });
  field.addEventListener('input', clearError);
  function syncMode() {
    const mode = active()?.dataset.tool;
    if (!mode) return;
    if (mode !== 'password' && location.hash === '#tab-password' && tabs.dataset.ready) {
      history.replaceState(history.state, '', location.pathname + location.search);
    }
    clearError();
    expand(secondary());
    field.inputMode = mode === 'email' ? 'email' : 'text';
    field.setAttribute('aria-describedby', 'panelSub ms-error' +
      (mode === 'deepsearch' ? ' ms-deep-context' : mode === 'email' ? ' linkedAccountsHelp' : ''));
    document.getElementById('tool').dataset.mode = mode;
  }
  new MutationObserver(syncMode).observe(tabs, { subtree:true, childList:true, attributes:true, attributeFilter:['aria-selected'] });
  document.addEventListener('DOMContentLoaded', () => {
    syncMode();
    tabs.dataset.ready = 'true';
  }, { once:true });
  addEventListener('hashchange', () => {
    if (location.hash === '#tab-password') choose('password');
    if (location.hash === '#example-investigation') document.body.classList.remove('tool-mode');
  });
})();
