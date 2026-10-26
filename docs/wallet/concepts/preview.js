'use strict';

// Local presentation controls only. No storage, API, selection approval, or financial logic.
const names = {
  premium: 'ETRA Premium Card',
  lavender: 'ETRA Lavender Glass',
  neo: 'ETRA Neo Banking',
};
let balancesHidden = false;
const preview = document.querySelector('.page-preview');
const activeCard = document.querySelector('#active-card');
const visibility = document.querySelector('#visibility');

function updateMoneyVisibility() {
  document.querySelectorAll('.money').forEach((element) => {
    element.textContent = balancesHidden ? '••••' : element.dataset.value;
    if (balancesHidden) element.setAttribute('aria-label', 'المبلغ مخفي');
    else element.removeAttribute('aria-label');
  });
  visibility.setAttribute('aria-pressed', String(balancesHidden));
  visibility.querySelector('span').textContent = balancesHidden ? 'إظهار الأرصدة' : 'إخفاء الأرصدة';
}

function showConcept(key) {
  const source = document.querySelector(`[data-concept="${key}"] .wallet-card`);
  if (!source || !names[key]) return;
  activeCard.replaceChildren(source.cloneNode(true));
  preview.dataset.theme = key;
  document.querySelector('#active-concept').textContent = `العرض الحالي: ${names[key]}`;
  document.querySelectorAll('[data-view]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.view === key));
  });
  updateMoneyVisibility();
}

document.querySelectorAll('[data-view]').forEach((button) => {
  button.addEventListener('click', () => showConcept(button.dataset.view));
});
visibility.addEventListener('click', () => {
  balancesHidden = !balancesHidden;
  updateMoneyVisibility();
});
showConcept('premium');
