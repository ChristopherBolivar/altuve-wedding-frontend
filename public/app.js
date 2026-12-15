'use strict';

const byId = (id) => document.getElementById(id);
const heading = byId('heading');
const status = byId('status');
const invitationRoute = /^\/invites\/([A-Za-z0-9_-]{24,100})\/?$/.exec(location.pathname);
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const supabase = local ? 'http://127.0.0.1:55421' : 'https://qfretwtxfkrofoqrkrly.supabase.co';
const edge = supabase + '/functions/v1/wedding/api';
let photoUrl = '';
let photoRevision = 0;
let fieldId = 0;

async function request(path, options = {}) {
  const headers = new Headers(options.headers);
  headers.set('Authorization', 'Bearer ' + invitationRoute[1]);
  const response = await fetch(edge + path, { ...options, headers, referrerPolicy: 'no-referrer' });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.error || 'Please try again.');
    error.status = response.status;
    throw error;
  }
  return response;
}

function jsonPut(data) {
  return { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
}

function field(parent, text, input) {
  const wrapper = document.createElement('div');
  wrapper.className = 'attendee-field';
  const label = document.createElement('label');
  input.id = 'rsvp-field-' + (++fieldId);
  label.htmlFor = input.id;
  label.textContent = text;
  wrapper.append(label, input);
  parent.append(wrapper);
  return wrapper;
}

function selectOption(select, text, value) {
  select.append(new Option(text, value));
}

function renderRsvp(data) {
  const { invitation, mealOptions, closed } = data;
  const form = byId('rsvp-form');
  const guests = byId('rsvp-guests');
  guests.replaceChildren();
  const readers = invitation.guests.map((guest) => {
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = guest.plusOne ? 'Plus-one' : guest.name;
    group.append(legend);

    const attending = document.createElement('select');
    attending.required = true;
    selectOption(attending, 'Choose a response', '');
    selectOption(attending, 'Yes, attending', 'attending');
    selectOption(attending, 'No, declining', 'declined');
    selectOption(attending, 'Tentative', 'tentative');
    const current = guest.rsvpStatus || (guest.attending === null ? 'pending' : guest.attending ? 'attending' : 'declined');
    attending.value = current === 'pending' ? '' : current;
    field(group, guest.plusOne ? 'Will your plus-one attend?' : 'Will you attend?', attending);

    const details = document.createElement('div');
    details.className = 'attendee-fields';
    const companion = document.createElement('input');
    if (guest.plusOne) {
      companion.value = guest.companionName;
      companion.maxLength = 120;
      field(details, 'Plus-one name', companion);
    }
    const meal = document.createElement('select');
    selectOption(meal, 'No selection', '');
    for (const option of new Set([...mealOptions, ...(guest.meal ? [guest.meal] : [])])) {
      selectOption(meal, option, option);
    }
    if (meal.options.length > 1) field(details, 'Meal choice (optional)', meal);
    meal.value = guest.meal || '';
    const dietary = document.createElement('textarea');
    dietary.rows = 2;
    dietary.maxLength = 500;
    dietary.value = guest.dietary;
    field(details, 'Allergies or dietary restrictions (optional)', dietary);
    const reason = document.createElement('textarea');
    reason.rows = 2;
    reason.maxLength = 500;
    reason.value = guest.reason ?? '';
    const reasonField = field(group, 'Reason', reason);
    const reasonLabel = reasonField.querySelector('label');
    function sync() {
      const yes = attending.value === 'attending';
      const tentative = attending.value === 'tentative';
      const declined = attending.value === 'declined';
      details.hidden = !yes;
      companion.required = guest.plusOne && yes;
      reasonField.hidden = !tentative && !declined;
      reason.required = tentative || (declined && !guest.plusOne);
      reasonLabel.textContent = declined && guest.plusOne ? 'Reason (optional)' : 'Brief reason';
    }
    attending.onchange = sync;
    sync();
    group.insertBefore(details, reasonField);
    group.disabled = closed;
    guests.append(group);
    return () => ({
      id: guest.id, status: attending.value, reason: reason.value.trim(), meal: meal.value, dietary: dietary.value.trim(),
      ...(guest.plusOne ? { companionName: companion.value.trim() } : {}),
    });
  });

  const save = form.querySelector('button');
  save.hidden = closed;
  save.disabled = closed;
  form.hidden = false;
  byId('rsvp-status').textContent = closed ? 'RSVPs have closed.' : (invitation.respondedAt ? 'Your RSVP is saved.' : '');
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (save.disabled || closed) return;
    save.disabled = true;
    byId('rsvp-status').textContent = 'Saving…';
    try {
      const response = await request('/rsvp', jsonPut({ guests: readers.map((read) => read()) }));
      renderRsvp(await response.json());
    } catch (error) {
      byId('rsvp-status').textContent = error.message;
      save.disabled = false;
    }
  };
}

let wishesLoaded = false;
let wishesLoading = false;

async function openSection(wishes) {
  byId('rsvp-tab').setAttribute('aria-pressed', String(!wishes));
  byId('wishes-tab').setAttribute('aria-pressed', String(wishes));
  byId('rsvp-panel').hidden = wishes;
  byId('wishes-panel').hidden = !wishes;
  if (!wishes || wishesLoaded || wishesLoading) return;
  wishesLoading = true;
  byId('wish-status').textContent = 'Loading…';
  try {
    const response = await request('/invites/wishes');
    const { message } = await response.json();
    byId('wish').value = message;
    byId('wishes-form').hidden = false;
    byId('wish-status').textContent = message ? 'Your message is saved.' : '';
    wishesLoaded = true;
  } catch (error) {
    byId('wish-status').textContent = error.message;
  } finally {
    wishesLoading = false;
  }
}

byId('rsvp-tab').onclick = () => openSection(false);
byId('wishes-tab').onclick = () => openSection(true);

byId('wishes-form').onsubmit = async (event) => {
  event.preventDefault();
  const save = event.currentTarget.querySelector('button');
  const output = byId('wish-status');
  const wish = byId('wish');
  save.disabled = wish.disabled = true;
  output.textContent = 'Saving…';
  try {
    const { message } = await (await request('/invites/wishes', jsonPut({ message: wish.value }))).json();
    wish.value = message;
    output.textContent = message ? 'Your message is saved.' : 'Message cleared.';
  } catch (error) {
    output.textContent = error.message;
  } finally {
    save.disabled = wish.disabled = false;
  }
};

function showPhoto(blob) {
  if (photoUrl) URL.revokeObjectURL(photoUrl);
  photoUrl = blob ? URL.createObjectURL(blob) : '';
  const preview = byId('profile-picture');
  if (photoUrl) preview.src = photoUrl;
  else preview.removeAttribute('src');
  preview.hidden = !photoUrl;
  byId('remove-photo').hidden = !photoUrl;
}

async function loadPhoto() {
  const revision = photoRevision;
  try {
    const response = await request('/invites/profile-photo');
    const photo = await response.blob();
    if (revision === photoRevision) showPhoto(photo);
  } catch (error) {
    if (revision === photoRevision && error.status !== 404) byId('photo-status').textContent = error.message;
  }
}

const upload = byId('profile-upload');
const remove = byId('remove-photo');
upload.onchange = async () => {
  const file = upload.files[0];
  if (!file) return;
  const output = byId('photo-status');
  if (file.size > 4 * 1024 * 1024) {
    output.textContent = 'Choose a photo up to 4 MiB.';
    upload.value = '';
    return;
  }
  const extension = file.name.toLowerCase().split('.').pop();
  const mime = file.type || Object.freeze({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' })[extension];
  photoRevision++;
  upload.disabled = remove.disabled = true;
  output.textContent = 'Uploading…';
  try {
    await request('/invites/profile-photo', { method: 'PUT', headers: { 'Content-Type': mime || 'application/octet-stream' }, body: file });
    showPhoto(file);
    output.textContent = 'Profile photo saved.';
  } catch (error) {
    output.textContent = error.message;
  } finally {
    upload.disabled = remove.disabled = false;
    upload.value = '';
  }
};

remove.onclick = async () => {
  photoRevision++;
  upload.disabled = remove.disabled = true;
  try {
    await request('/invites/profile-photo', { method: 'DELETE' });
    showPhoto(null);
    byId('photo-status').textContent = 'Profile photo removed.';
  } catch (error) {
    byId('photo-status').textContent = error.message;
  } finally {
    upload.disabled = remove.disabled = false;
  }
};

async function loadInvitation() {
  heading.textContent = 'Wedding invitation';
  status.hidden = false;
  if (!invitationRoute) {
    status.textContent = 'This invitation link is invalid or inactive.';
    return;
  }
  status.textContent = 'Looking up your invitation…';
  try {
    const result = await (await request('/rsvp')).json();
    const { name, displayName } = result.invitation;
    heading.textContent = name;
    if (displayName) {
      byId('display-name').textContent = 'Display name: ' + displayName;
      byId('display-name').hidden = false;
    }
    status.hidden = true;
    byId('invitation').hidden = false;
    renderRsvp(result);
    loadPhoto();
  } catch (error) {
    status.textContent = error.status === 404 ? 'This invitation link is invalid or inactive.' : 'Couldn’t load your invitation. Please try again.';
  }
}

if (/^\/invites(?:\/|$)/.test(location.pathname)) loadInvitation();
