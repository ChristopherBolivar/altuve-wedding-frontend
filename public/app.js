'use strict';

const heading = document.getElementById('heading');
const status = document.getElementById('status');
const invitationRoute = /^\/invites\/([A-Za-z0-9_-]{24,100})\/?$/.exec(location.pathname);
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const supabase = local ? 'http://127.0.0.1:55421' : 'https://qfretwtxfkrofoqrkrly.supabase.co';

async function loadName() {
  heading.textContent = 'Wedding invitation';
  if (!invitationRoute) {
    status.textContent = 'This invitation link is invalid or inactive.';
    status.hidden = false;
    return;
  }
  status.textContent = 'Looking up your invitation…';
  status.hidden = false;
  try {
    const response = await fetch(supabase + '/functions/v1/wedding/api/invites/name', {
      headers: { Authorization: 'Bearer ' + invitationRoute[1] },
      referrerPolicy: 'no-referrer',
    });
    if (response.status === 404) {
      status.textContent = 'This invitation link is invalid or inactive.';
      return;
    }
    if (!response.ok) throw new Error();
    const { name, displayName } = await response.json();
    if (typeof name !== 'string' || !name) throw new Error();
    heading.textContent = name;
    if (typeof displayName === 'string' && displayName) {
      const display = document.getElementById('display-name');
      display.textContent = 'Display name: ' + displayName;
      display.hidden = false;
    }
    status.textContent = '';
    status.hidden = true;
  } catch {
    status.textContent = 'Couldn’t load your invitation. Please try again.';
  }
}

if (/^\/invites(?:\/|$)/.test(location.pathname)) loadName();
