'use strict';

const byId = (id) => document.getElementById(id);
const invitationCode = /^\/invites\/([A-Za-z0-9_-]{24,100})\/?$/.exec(location.pathname)?.[1];
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
const edge = (local ? 'http://127.0.0.1:55421' : 'https://qfretwtxfkrofoqrkrly.supabase.co') + '/functions/v1/wedding/api';
const form = byId('wizard');
const panel = byId('question-panel');
const formStatus = byId('form-status');
const back = byId('back');
const next = byId('next');

let wedding = {};
let rsvpForm;
let formVersion;
let customAnswers = {};
let answers = [];
let meals = [];
let wish = '';
let publicWishConsent = false;
let hasSavedPhoto = false;
let selfie;
let previewUrl = '';
let stepIndex = 0;
let busy = false;
let readAnswer;
let focusTarget;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function request(path, options = {}) {
  const headers = new Headers(options.headers);
  headers.set('Authorization', 'Bearer ' + invitationCode);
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

function showPhoto(blob) {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(blob);
  const preview = byId('profile-picture');
  preview.src = previewUrl;
  preview.hidden = false;
}

function ceremonyDate(value) {
  const localTime = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(value || '');
  if (!localTime) return '';
  const date = new Date(localTime[1] + 'T' + localTime[2] + ':00Z');
  if (Number.isNaN(date.getTime())) return '';
  const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' }).format(date);
  const time = new Intl.DateTimeFormat('en-US', { timeStyle: 'short', timeZone: 'UTC' }).format(date);
  return day + ' at ' + time;
}

function copy(key, fallback) {
  return rsvpForm.copy?.[key] || fallback;
}

function endingPath() {
  const namedGuests = answers.filter(guest => !guest.plusOne);
  const status = namedGuests[0]?.status;
  return namedGuests.length === 1 && ['declined', 'tentative'].includes(status) ? status : '';
}

function getSteps() {
  const steps = [];
  const date = ceremonyDate(wedding.startsAt);
  const shortPath = endingPath();
  for (const section of rsvpForm.sections) {
    if (shortPath && section.id === 'closing') continue;
    const subjects = section.id === 'rsvp'
      ? (shortPath ? answers.filter(guest => !guest.plusOne) : answers)
      : [answers.find(guest => !guest.plusOne)];
    for (const guest of subjects) {
      if (!guest) continue;
      const answerKey = id => section.id === 'rsvp' ? id + ':' + guest.id : id;
      const activeOptions = new Map();
      for (const item of section.components) {
        const previousCount = steps.length;
        const first = guest === answers[0];
        const companionQuestion = guest.plusOne && item.companionQuestion ? item.companionQuestion : item.question;
        switch (item.type) {
          case 'attendance':
            steps.push({ type: 'radio', item: guest, key: 'status', invitation: first,
              question: companionQuestion.replaceAll('{date}', date ? ' on ' + date : ' the wedding'),
              options: [['attending', item.optionLabels?.attending || 'Yes'],
                ['declined', item.optionLabels?.declined || 'No'], ['tentative', item.optionLabels?.tentative || 'Tentative']], required: true, hint: item.hint });
            break;
          case 'companion':
            if (guest.plusOne && guest.status === 'attending') steps.push({
              type: 'input', item: guest, key: 'companionName', question: item.question, hint: item.hint, required: true, max: 120 });
            break;
          case 'meal': {
            const choices = [...new Set([...meals, ...(guest.meal ? [guest.meal] : [])])];
            if (guest.status === 'attending' && choices.length) steps.push({
              type: 'radio', item: guest, key: 'meal', required: true, question: companionQuestion, hint: item.hint,
              options: [...choices.map(choice => [choice, choice]), ['', copy('noMealOption', 'No preference')]],
            });
            break;
          }
          case 'dietary':
            if (guest.status === 'attending') steps.push({
              type: 'textarea', item: guest, key: 'dietary', max: 500, question: companionQuestion, hint: item.hint,
            });
            break;
          case 'reason':
            if (guest.status === 'tentative' || (guest.status === 'declined' && !guest.plusOne)) steps.push({
              type: 'textarea', item: guest, key: 'reason', required: true, max: 500,
              question: guest.status === 'tentative' ? item.tentativeQuestion : item.question, hint: item.hint,
            });
            break;
          case 'wish':
            steps.push({ type: 'wish', question: item.question, hint: item.hint, required: true, max: 1000 });
            break;
          case 'selfie':
            steps.push({ type: 'selfie', question: item.question, hint: item.hint });
            break;
          default: {
            if (item.branch !== 'all' && item.branch !== guest.status) break;
            if (item.condition && activeOptions.get(item.condition.field) !== item.condition.value) break;
            const key = answerKey(item.id);
            const value = customAnswers[key];
            if ((item.type === 'choice' && item.options.includes(value)) ||
                (item.type === 'checkbox' && value === 'checked')) activeOptions.set(item.id, value);
            const common = { item: customAnswers, key, question: item.question, hint: item.hint, required: item.required };
            if (item.type === 'choice') {
              const options = item.options.map(choice => [choice, choice]);
              if (!item.required) options.push(['', copy('skipOption', 'Skip')]);
              steps.push({ ...common, type: 'radio', options });
            } else if (item.type === 'checkbox') {
              steps.push({ ...common, type: 'checkbox', label: item.checkboxLabel });
            } else {
              steps.push({ ...common, type: item.type === 'longText' ? 'textarea' : 'input', max: item.type === 'longText' ? 1000 : 160 });
            }
          }
        }
        if (steps.length > previousCount) Object.assign(steps.at(-1), {
          continueLabel: item.continueLabel, backLabel: item.backLabel,
        });
      }
    }
  }
  return steps;
}

function renderStep(focus = true) {
  const steps = getSteps();
  const step = steps[stepIndex];
  const last = stepIndex === steps.length - 1;
  formStatus.textContent = '';
  panel.replaceChildren();
  back.hidden = stepIndex === 0;
  back.textContent = step.backLabel || copy('backButton', 'Back');
  next.textContent = step.continueLabel || (last ? copy('submitButton', 'Submit RSVP') : copy('continueButton', 'Continue'));

  if (step.invitation) {
    panel.append(element('p', wedding.coupleNames
      ? rsvpForm.introduction.replaceAll('{coupleNames}', wedding.coupleNames)
      : rsvpForm.introductionFallback));
  }

  const group = element(step.type === 'radio' ? 'fieldset' : 'div');
  const question = element(step.type === 'radio' ? 'legend' : 'h2', step.question);
  question.id = 'question';
  if (step.type !== 'radio') question.tabIndex = -1;
  group.append(question);
  if (step.invitation) {
    const location = [wedding.venueName, wedding.address].filter(Boolean).join('\n');
    if (location) group.append(element('p', location, 'address'));
  }
  if (step.type === 'wish') group.append(element('p', 'Your message will be displayed publicly on the wedding website.', 'hint'));
  if (step.hint) group.append(element('p', step.hint, 'hint'));
  panel.append(group);

  if (step.type === 'radio') {
    const options = element('div', '', 'choices');
    for (const [value, text] of step.options) {
      const label = element('label', '', 'choice');
      const input = element('input');
      input.type = 'radio';
      input.name = 'answer';
      input.value = value;
      input.checked = step.item[step.key] === value &&
        (step.key !== 'meal' || step.item.mealAnswered);
      label.append(input, document.createTextNode(text));
      options.append(label);
    }
    group.append(options);
    focusTarget = options.querySelector('input:checked') || options.querySelector('input');
    readAnswer = () => {
      const selected = options.querySelector('input:checked');
      if (!selected) throw new Error(copy('choiceRequired', 'Choose a response to continue.'));
      step.item[step.key] = selected.value;
      if (step.key === 'meal') step.item.mealAnswered = true;
    };
  } else if (step.type === 'checkbox') {
    const label = element('label', '', 'choice question-input');
    const input = element('input');
    input.type = 'checkbox';
    input.checked = step.item[step.key] === 'checked';
    label.append(input, document.createTextNode(step.label));
    group.append(label);
    focusTarget = input;
    readAnswer = () => {
      if (step.required && !input.checked) throw new Error(copy('choiceRequired', 'Choose a response to continue.'));
      step.item[step.key] = input.checked ? 'checked' : '';
    };
  } else if (step.type === 'selfie') {
    renderSelfie(group);
  } else {
    const input = element(step.type === 'input' ? 'input' : 'textarea', '', 'question-input');
    input.setAttribute('aria-labelledby', 'question');
    input.maxLength = step.max;
    if (step.type === 'input') input.autocomplete = 'off';
    else input.rows = 4;
    input.value = step.type === 'wish' ? wish : (step.item[step.key] ?? '');
    group.append(input);
    const consent = element('input');
    if (step.type === 'wish') {
      const label = element('label', '', 'wish-consent');
      consent.type = 'checkbox';
      consent.checked = publicWishConsent;
      label.append(consent, document.createTextNode('I understand my wish will be displayed publicly.'));
      group.append(label);
    }
    focusTarget = input;
    readAnswer = () => {
      const value = input.value.trim();
      if (!value && step.required) {
        focusTarget = input;
        throw new Error(copy('textRequired', 'Enter an answer to continue.'));
      }
      if (step.type === 'wish') {
        wish = value;
        publicWishConsent = consent.checked;
        if (!publicWishConsent) {
          focusTarget = consent;
          throw new Error('Acknowledge that your wish will be displayed publicly to continue.');
        }
      } else step.item[step.key] = value;
    };
  }
  if (focus) focusTarget.focus({ preventScroll: true });
}

async function preparePhoto(file) {
  const maximum = 4 * 1024 * 1024;
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...bytes);
  let mime;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) mime = 'image/jpeg';
  else if (signature.startsWith('\x89PNG\r\n\x1a\n')) mime = 'image/png';
  else if (/^GIF8[79]a/.test(signature)) mime = 'image/gif';
  else if (signature.startsWith('RIFF') && signature.slice(8) === 'WEBP') mime = 'image/webp';
  if (mime && file.size <= maximum) return new Blob([file], { type: mime });

  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight) throw new Error();
    const scale = Math.min(1, 1200 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .85));
    if (!blob || blob.size > maximum) throw new Error();
    return blob;
  } catch {
    throw new Error('Choose a JPEG, PNG, GIF or WebP photo up to 4 MiB.');
  } finally {
    URL.revokeObjectURL(source);
  }
}

function renderSelfie(group) {
  const sources = element('div', '', 'photo-sources question-input');
  function photoSource(text, camera) {
    const label = element('label', text, 'photo-source');
    const input = element('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (camera) input.setAttribute('capture', 'user');
    label.append(input);
    sources.append(label);
    return input;
  }
  const camera = photoSource(copy('takePhotoButton', 'Take a selfie'), true);
  const picker = photoSource(copy('choosePhotoButton', 'Choose a photo'), false);
  const preview = element('img', '', 'selfie-preview');
  preview.alt = 'Selfie preview';
  preview.hidden = !previewUrl;
  if (previewUrl) preview.src = previewUrl;
  group.append(sources, preview);
  focusTarget = camera;
  async function selectPhoto(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    if (!file) return;
    busy = next.disabled = back.disabled = camera.disabled = picker.disabled = true;
    formStatus.textContent = 'Preparing your photo…';
    try {
      selfie = await preparePhoto(file);
      showPhoto(selfie);
      preview.src = previewUrl;
      preview.hidden = false;
      formStatus.textContent = '';
    } catch (error) {
      formStatus.textContent = error.message;
    } finally {
      busy = next.disabled = back.disabled = camera.disabled = picker.disabled = false;
      input.value = '';
    }
  }
  camera.onchange = picker.onchange = selectPhoto;
  readAnswer = () => {
    if (!selfie && !hasSavedPhoto) throw new Error(copy('photoRequired', 'Add your selfie to submit the RSVP.'));
  };
}

back.onclick = () => {
  if (busy || stepIndex === 0) return;
  try { readAnswer(); } catch {}
  stepIndex--;
  renderStep();
};

form.onsubmit = async (event) => {
  event.preventDefault();
  if (busy) return;
  try {
    readAnswer();
  } catch (error) {
    formStatus.textContent = error.message;
    focusTarget.focus();
    return;
  }
  if (stepIndex < getSteps().length - 1) {
    stepIndex++;
    renderStep();
    return;
  }

  const photoInputs = panel.querySelectorAll('input[type="file"]');
  busy = next.disabled = back.disabled = true;
  for (const input of photoInputs) input.disabled = true;
  formStatus.textContent = 'Saving your response…';
  try {
    const shortPath = endingPath();
    if (!shortPath) {
      if (selfie) {
        await request('/invites/profile-photo', {
          method: 'PUT', headers: { 'Content-Type': selfie.type }, body: selfie,
        });
        hasSavedPhoto = true;
        selfie = undefined;
      }
      await request('/invites/wishes', jsonPut({ message: wish, publicConsent: publicWishConsent }));
    }
    await request('/rsvp', jsonPut({
      formVersion, formAnswers: customAnswers,
      guests: answers.filter(guest => !shortPath || !guest.plusOne).map(({ id, status, reason, meal, dietary, companionName, plusOne }) => ({
        id, status, reason, meal, dietary, ...(plusOne ? { companionName } : {}),
      })),
    }));
    showComplete();
  } catch (error) {
    formStatus.textContent = error.message;
  } finally {
    busy = next.disabled = back.disabled = false;
    for (const input of photoInputs) input.disabled = false;
  }
};

function showComplete() {
  form.hidden = true;
  byId('complete').hidden = false;
  const path = endingPath();
  if (path) byId('profile-picture').hidden = true;
  const title = path === 'declined' ? copy('declineConfirmationTitle', 'Thank you for letting us know.')
    : path === 'tentative' ? copy('tentativeConfirmationTitle', 'Tentative RSVP saved.')
    : copy('confirmationTitle', 'Thank you for your response.');
  const message = path === 'declined' ? copy('declineConfirmationMessage', 'We’ve saved your response.')
    : path === 'tentative' ? copy('tentativeConfirmationMessage', 'Open this invitation again when you’re ready to confirm.')
    : copy('confirmationMessage', 'Your RSVP, wishes, and photo have been saved.');
  byId('completion-title').textContent = title;
  byId('completion-message').textContent = message;
  byId('edit-response').textContent = copy('editButton', 'Edit my response');
  byId('completion-title').focus();
}

byId('edit-response').onclick = () => {
  stepIndex = 0;
  byId('complete').hidden = true;
  byId('profile-picture').hidden = !previewUrl;
  form.hidden = false;
  renderStep();
};

async function loadInvitation() {
  const heading = byId('heading');
  const status = byId('status');
  heading.textContent = 'Wedding invitation';
  status.hidden = false;
  if (!invitationCode) {
    status.textContent = 'This invitation link is invalid or inactive.';
    return;
  }
  status.textContent = 'Looking up your invitation…';
  try {
    const [rsvp, message, details, photo, configuration] = await Promise.all([
      request('/rsvp').then((response) => response.json()),
      request('/invites/wishes').then((response) => response.json()),
      fetch('/wedding-details', { signal: AbortSignal.timeout(6000) }).then((response) => response.json()).catch(() => ({})),
      request('/invites/profile-photo').then((response) => response.blob()).catch((error) => {
        if (error.status === 404) return null;
        throw error;
      }),
      request('/rsvp/form').then(response => response.json()),
    ]);
    rsvpForm = configuration.form;
    formVersion = configuration.version;
    customAnswers = rsvp.formAnswers ?? {};
    const { invitation, mealOptions, closed } = rsvp;
    const { name, displayName, guests } = invitation;
    heading.textContent = name;
    if (displayName) {
      byId('display-name').textContent = 'Display name: ' + displayName;
      byId('display-name').hidden = false;
    }
    if (photo) showPhoto(photo);
    hasSavedPhoto = Boolean(photo);
    if (closed) {
      status.textContent = 'RSVPs have closed.';
      return;
    }
    status.hidden = true;
    wedding = details;
    meals = mealOptions;
    wish = message.message;
    publicWishConsent = Boolean(message.publicConsent);
    answers = guests.map((guest) => ({
      ...guest,
      status: guest.rsvpStatus === 'pending' ? '' : guest.rsvpStatus,
      reason: guest.reason || '',
      mealAnswered: guest.rsvpStatus === 'attending',
    }));
    byId('invitation').hidden = false;
    if (invitation.respondedAt && (endingPath() || (wish && hasSavedPhoto))) showComplete();
    else renderStep(false);
  } catch (error) {
    status.textContent = error.status === 404 ? 'This invitation link is invalid or inactive.' : 'Couldn’t load your invitation. Please try again.';
  }
}

if (/^\/invites(?:\/|$)/.test(location.pathname)) loadInvitation();
