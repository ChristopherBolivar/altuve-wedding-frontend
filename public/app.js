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

let language = 'en';
const languagePicker = byId('invitation-language');
const localized = (english, spanish) => (language === 'es' && spanish) || english;
let wedding = {};
let guestNames;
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
  const day = new Intl.DateTimeFormat(language === 'es' ? 'es' : 'en-US', { dateStyle: 'full', timeZone: 'UTC' }).format(date);
  const time = new Intl.DateTimeFormat(language === 'es' ? 'es' : 'en-US', { timeStyle: 'short', timeZone: 'UTC' }).format(date);
  return day + localized(' at ', ' a las ') + time;
}

function copy(key, fallback) {
  return localized(rsvpForm.copy?.[key] || fallback, rsvpForm.spanish?.copy?.[key]);
}

function personalize(text) {
  const values = {
    displayName: guestNames?.displayName || guestNames?.guestName,
    guestName: guestNames?.guestName,
    coupleNames: wedding.coupleNames || localized('the couple', 'los novios'),
    venueName: wedding.venueName || localized('the wedding venue', 'el lugar de la boda'),
  };
  return text?.replace(/\{(displayName|guestName|coupleNames|venueName|weddingDate|date)\}/g, (_, variable) => {
    if (variable === 'date' || variable === 'weddingDate') {
      const date = ceremonyDate(wedding.startsAt);
      if (variable === 'weddingDate') return date || localized('the wedding date', 'la fecha de la boda');
      return date ? localized(' on ', ' el ') + date : '';
    }
    return values[variable] || '';
  });
}

function endingPath() {
  const namedGuests = answers.filter(guest => !guest.plusOne);
  const status = namedGuests[0]?.status;
  return namedGuests.length === 1 && ['declined', 'tentative'].includes(status) ? status : '';
}

function getSteps() {
  const steps = [];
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
        const translated = item.spanish ?? {};
        const question = localized(item.question, translated.question);
        const companionQuestion = guest.plusOne && item.companionQuestion
          ? localized(item.companionQuestion, translated.companionQuestion) : question;
        const hint = localized(item.hint, translated.hint);
        switch (item.type) {
          case 'attendance':
            steps.push({ type: 'radio', item: guest, key: 'status', invitation: first,
              question: companionQuestion,
              options: [['attending', localized(item.optionLabels?.attending || 'Yes', translated.optionLabels?.attending)],
                ['declined', localized(item.optionLabels?.declined || 'No', translated.optionLabels?.declined)], ['tentative', localized(item.optionLabels?.tentative || 'Tentative', translated.optionLabels?.tentative)]], required: true, hint });
            break;
          case 'companion':
            if (guest.plusOne && guest.status === 'attending') steps.push({
              type: 'input', item: guest, key: 'companionName', question, hint, required: true, max: 120 });
            break;
          case 'meal': {
            const choices = [...new Set([...meals, ...(guest.meal ? [guest.meal] : [])])];
            if (guest.status === 'attending' && choices.length) steps.push({
              type: 'radio', item: guest, key: 'meal', required: true, question: companionQuestion, hint,
              options: [...choices.map(choice => [choice, localized(choice,
                rsvpForm.spanish?.mealOptions?.[meals.indexOf(choice)])]), ['', copy('noMealOption', 'No preference')]],
            });
            break;
          }
          case 'dietary':
            if (guest.status === 'attending') steps.push({
              type: 'textarea', item: guest, key: 'dietary', max: 500, question: companionQuestion, hint,
            });
            break;
          case 'reason':
            if (guest.status === 'tentative' || (guest.status === 'declined' && !guest.plusOne)) steps.push({
              type: 'textarea', item: guest, key: 'reason', required: true, max: 500,
              question: guest.status === 'tentative' ? localized(item.tentativeQuestion, translated.tentativeQuestion) : question, hint,
            });
            break;
          case 'wish':
            steps.push({ type: 'wish', question, hint, required: true, max: 1000 });
            break;
          case 'selfie':
            steps.push({ type: 'selfie', question, hint });
            break;
          default: {
            if (item.branch !== 'all' && item.branch !== guest.status) break;
            if (item.condition && activeOptions.get(item.condition.field) !== item.condition.value) break;
            const key = answerKey(item.id);
            const value = customAnswers[key];
            if ((item.type === 'choice' && item.options.includes(value)) ||
                (item.type === 'checkbox' && value === 'checked')) activeOptions.set(item.id, value);
            const common = { item: customAnswers, key, question, hint, required: item.required };
            if (item.type === 'choice') {
              const options = item.options.map((choice, index) => [choice, localized(choice, translated.options?.[index])]);
              if (!item.required) options.push(['', copy('skipOption', 'Skip')]);
              steps.push({ ...common, type: 'radio', options });
            } else if (item.type === 'checkbox') {
              steps.push({ ...common, type: 'checkbox', label: localized(item.checkboxLabel, translated.checkboxLabel) });
            } else {
              steps.push({ ...common, type: item.type === 'longText' ? 'textarea' : 'input', max: item.type === 'longText' ? 1000 : 160 });
            }
          }
        }
        if (steps.length > previousCount) Object.assign(steps.at(-1), {
          continueLabel: localized(item.continueLabel, translated.continueLabel), backLabel: localized(item.backLabel, translated.backLabel),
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
    const intro = wedding.coupleNames
      ? localized(rsvpForm.introduction, rsvpForm.spanish?.introduction)
      : localized(rsvpForm.introductionFallback, rsvpForm.spanish?.introductionFallback);
    panel.append(element('p', personalize(intro)));
  }

  const group = element(step.type === 'radio' ? 'fieldset' : 'div');
  const question = element(step.type === 'radio' ? 'legend' : 'h2', personalize(step.question));
  question.id = 'question';
  if (step.type !== 'radio') question.tabIndex = -1;
  group.append(question);
  if (step.invitation) {
    const location = [wedding.venueName, wedding.address].filter(Boolean).join('\n');
    if (location) group.append(element('p', location, 'address'));
  }
  if (step.type === 'wish') group.append(element('p', localized('Your message will be displayed publicly on the wedding website.', 'Tu mensaje se mostrará públicamente en el sitio web de la boda.'), 'hint'));
  if (step.hint) group.append(element('p', personalize(step.hint), 'hint'));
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
      label.append(consent, document.createTextNode(localized('I understand my wish will be displayed publicly.', 'Entiendo que mi mensaje se mostrará públicamente.')));
      group.append(label);
    }
    focusTarget = input;
    readAnswer = (validate = true) => {
      const value = validate ? input.value.trim() : input.value;
      if (validate && !value && step.required) {
        focusTarget = input;
        throw new Error(copy('textRequired', 'Enter an answer to continue.'));
      }
      if (step.type === 'wish') {
        wish = value;
        publicWishConsent = consent.checked;
        if (validate && !publicWishConsent) {
          focusTarget = consent;
          throw new Error(localized('Acknowledge that your wish will be displayed publicly to continue.', 'Para continuar, confirma que tu mensaje se mostrará públicamente.'));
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
    throw new Error(localized('Choose a JPEG, PNG, GIF or WebP photo up to 4 MiB.', 'Elige una foto JPEG, PNG, GIF o WebP de hasta 4 MiB.'));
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
  preview.alt = localized('Selfie preview', 'Vista previa de la selfie');
  preview.hidden = !previewUrl;
  if (previewUrl) preview.src = previewUrl;
  group.append(sources, preview);
  focusTarget = camera;
  async function selectPhoto(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    if (!file) return;
    busy = next.disabled = back.disabled = camera.disabled = picker.disabled = true;
    formStatus.textContent = localized('Preparing your photo…', 'Preparando tu foto…');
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
  formStatus.textContent = localized('Saving your response…', 'Guardando tu respuesta…');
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

function showComplete(focus = true) {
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
  byId('completion-title').textContent = personalize(title);
  byId('completion-message').textContent = personalize(message);
  byId('edit-response').textContent = copy('editButton', 'Edit my response');
  if (focus) byId('completion-title').focus();
}

byId('edit-response').onclick = () => {
  stepIndex = 0;
  byId('complete').hidden = true;
  byId('profile-picture').hidden = !previewUrl;
  form.hidden = false;
  renderStep();
};

function applyLanguage(value) {
  language = value;
  languagePicker.value = value;
  document.documentElement.lang = value;
  byId('profile-picture').alt = localized('Your profile photo', 'Tu foto de perfil');
  const displayName = byId('display-name');
  if (displayName.dataset.name) displayName.textContent = localized('Display name: ', 'Nombre para mostrar: ') + displayName.dataset.name;
}

languagePicker.onchange = () => {
  if (busy) {
    languagePicker.value = language;
    return;
  }
  if (!form.hidden && readAnswer) {
    try { readAnswer(false); } catch {}
  }
  applyLanguage(languagePicker.value);
  if (!byId('complete').hidden) showComplete(false);
  else if (!byId('invitation').hidden) renderStep(false);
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
    guestNames = { displayName, guestName: guests.find(guest => !guest.plusOne)?.name || name };
    byId('display-name').dataset.name = displayName ?? '';
    const supported = rsvpForm.supportedLanguages ?? (rsvpForm.spanishEnabled ? ['en', 'es'] : ['en']);
    const browserLanguage = navigator.languages.map(locale => locale.toLowerCase().split('-')[0])
      .find(locale => supported.includes(locale));
    const preferred = supported.includes(rsvp.preferredLanguage) ? rsvp.preferredLanguage : browserLanguage;
    applyLanguage(supported.length === 1 ? supported[0] : preferred ?? supported[0]);
    heading.textContent = name;
    if (displayName) {
      byId('display-name').hidden = false;
    }
    if (photo) showPhoto(photo);
    hasSavedPhoto = Boolean(photo);
    if (closed) {
      status.textContent = localized('RSVPs have closed.', 'El plazo para confirmar asistencia ha terminado.');
      return;
    }
    status.hidden = true;
    languagePicker.hidden = supported.length === 1;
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
