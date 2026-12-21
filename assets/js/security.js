const menuButton = document.querySelector('.menu-button');
const navigation = document.querySelector('.navigation');
const dropdown = document.querySelector('.dropdown');

function setMenu(open) {
  menuButton.setAttribute('aria-expanded', String(open));
  menuButton.querySelector('span').textContent = open ? 'Close' : 'Menu';
  if (!open) dropdown.open = false;
}

menuButton.addEventListener('click', () => {
  setMenu(menuButton.getAttribute('aria-expanded') !== 'true');
});

document.addEventListener('click', event => {
  if (!dropdown.contains(event.target)) dropdown.open = false;
  if (!navigation.contains(event.target) || event.target.closest('a')) setMenu(false);
});

document.addEventListener('focusin', event => {
  if (!dropdown.contains(event.target)) dropdown.open = false;
  if (!navigation.contains(event.target)) setMenu(false);
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  if (dropdown.open) {
    dropdown.open = false;
    dropdown.querySelector('summary').focus();
  } else if (menuButton.getAttribute('aria-expanded') === 'true') {
    setMenu(false);
    menuButton.focus();
  }
});

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
if (!reducedMotion.matches) {
  const heading = document.querySelector('h1');
  const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  let index = 0;
  for (const node of nodes) {
    const words = node.data.split(/(\s+)/).map(text => {
      if (!text.trim()) return text;
      const word = document.createElement('span');
      word.textContent = text;
      word.className = 'word';
      word.style.setProperty('--i', index++);
      return word;
    });
    node.replaceWith(...words);
  }

  // Content stays visible if the observer or JavaScript is unavailable.
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('reveal');
      observer.unobserve(entry.target);
    }
  });
  document.querySelectorAll('.steps li, .outcomes li, .industry-image li, .principles li, .section h2, .panel h2').forEach(item => {
    if (item.matches('li')) {
      const order = Array.from(item.parentNode.children).indexOf(item);
      item.style.setProperty('--delay', order * 90 + 'ms');
    }
    observer.observe(item);
  });
}

const example = document.querySelector('.example');
if (example) {
  const replay = example.querySelector('button');
  const updates = example.querySelectorAll('div');
  function illustrateSteps() {
    if (reducedMotion.matches) return;
    updates.forEach((update, index) => {
      update.getAnimations().forEach(animation => animation.cancel());
      update.animate([
        { opacity: 0, transform: 'translateY(14px) scale(.97)', filter: 'blur(2px)' },
        { opacity: 1, transform: 'none', filter: 'blur(0)' }
      ], {
        duration: 590, delay: index * 850, fill: 'backwards',
        easing: 'cubic-bezier(.2, 1, .3, 1)'
      });
    });
  }
  const exampleObserver = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) {
      exampleObserver.disconnect();
      illustrateSteps();
    }
  });
  exampleObserver.observe(example);
  replay.addEventListener('click', () => {
    replay.animate([{ transform: 'rotate(-360deg)' }, { transform: 'none' }], 450);
    illustrateSteps();
  });
}

function setupExplorer(explorer) {
  const tabs = [...explorer.querySelectorAll('[role=tab]')];
  const scenes = explorer.querySelector('.scenes');
  let current = 0;
  let activeSpot;

  function closeSpot() {
    if (!activeSpot) return;
    activeSpot.setAttribute('aria-expanded', 'false');
    activeSpot.nextElementSibling.hidden = true;
    activeSpot = null;
  }

  // Constrain the open explanation to the image, including on narrow phones.
  function positionPopover() {
    if (!activeSpot) return;
    const popover = activeSpot.nextElementSibling;
    const frame = scenes.getBoundingClientRect();
    const target = activeSpot.getBoundingClientRect();
    const padding = 14;
    const middle = (target.left + target.right) / 2;
    const half = popover.offsetWidth / 2;
    const x = Math.min(frame.right - padding - half, Math.max(frame.left + padding + half, middle));
    const above = target.bottom + popover.offsetHeight + 30 > frame.bottom;
    popover.style.marginLeft = (x - middle) + 'px';
    popover.classList.toggle('above', above);
  }

  scenes.querySelectorAll('.spot button').forEach((button, i) => {
    const popover = button.nextElementSibling;
    popover.id = 'info-' + i;
    button.setAttribute('aria-controls', popover.id);
    button.addEventListener('click', () => {
      const wasOpen = activeSpot === button;
      closeSpot();
      if (wasOpen) return;
      activeSpot = button;
      button.setAttribute('aria-expanded', 'true');
      popover.hidden = false;
      positionPopover();
    });
  });

  window.addEventListener('resize', positionPopover);
  for (const event of ['click', 'focusin']) {
    document.addEventListener(event, e => {
      if (!e.target.closest('.spot') || e.target.closest('a')) closeSpot();
    });
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && activeSpot) {
      activeSpot.focus();
      closeSpot();
    }
  });

  function showTab(index, focus = false) {
    closeSpot();
    current = (index + tabs.length) % tabs.length;
    tabs.forEach((tab, i) => {
      const active = current === i;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !active;
    });
    explorer.style.setProperty('--tab', current);
    if (focus) tabs[current].focus();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('click', () => showTab(index));
    tab.addEventListener('keydown', event => {
      const keys = {ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: tabs.length - 1};
      if (!(event.key in keys)) return;
      event.preventDefault();
      showTab(keys[event.key], true);
    });
  });
  scenes.querySelector('.previous').addEventListener('click', () => showTab(current - 1));
  scenes.querySelector('.next').addEventListener('click', () => showTab(current + 1));

  let start;
  scenes.addEventListener('touchstart', event => {
    start = event.touches.length === 1 && !event.target.closest('button, a') ? event.touches[0] : null;
  }, { passive: true });
  scenes.addEventListener('touchend', event => {
    if (!start) return;
    const dx = event.changedTouches[0].clientX - start.clientX;
    const dy = event.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) > 56 && Math.abs(dx) > 2 * Math.abs(dy)) showTab(current + (dx < 0 ? 1 : -1));
    start = null;
  });

  document.querySelector('a[href="#explore"]').addEventListener('click', () => {
    tabs[current].focus({ preventScroll: true });
  });
}

function setupForm(form) {
  const topic = new URLSearchParams(location.search).get('topic');
  const option = [...form.elements.topic.options].find(option => option.dataset.topic === topic);
  if (option) option.selected = true;

  const submit = form.querySelector('button');
  const label = submit.textContent;
  const error = form.querySelector('.error');
  const confirmation = document.querySelector('.confirmation');

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    const data = new FormData(form);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    error.hidden = true;
    submit.disabled = true;
    submit.textContent = 'Sending request…';
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        body: data,
        headers: { Accept: 'application/json' },
        signal: controller.signal
      });
      if (!response.ok) throw new Error('Form submission failed');
      confirmation.querySelector('bdi').textContent = data.get('name').trim().split(/\s+/)[0];
      form.reset();
      form.hidden = true;
      confirmation.hidden = false;
      confirmation.focus({ preventScroll: true });
      confirmation.scrollIntoView({ block: 'center' });
    } catch {
      error.hidden = false;
      error.scrollIntoView({ block: 'nearest' });
    } finally {
      clearTimeout(timeout);
      submit.disabled = false;
      submit.textContent = label;
    }
  });
}

const explorer = document.querySelector('.explorer');
const form = document.querySelector('#health-check');
if (explorer) setupExplorer(explorer);
if (form) setupForm(form);
