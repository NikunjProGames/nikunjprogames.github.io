import { getApps, initializeApp } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-functions.js';
import {
  collection, doc, getDoc, getDocs, getFirestore, limit, onSnapshot,
  orderBy, query, serverTimestamp, setDoc, updateDoc
} from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js';

const MANAGER_EMAILS = new Set([
  'nikunjlui@gmail.com',
  'nikunjprogames@gmail.com',
  'proestese@gmail.com',
  'nikunjhjjjlui@gmail.com',
  'nikunjhhjjj@gmail.com'
]);
const config = {
  apiKey: 'AIzaSyAZeHHIF2uOS-K5s6kZEffx-itN6xyxFk8',
  authDomain: 'pleyz-dd9f8.firebaseapp.com',
  projectId: 'pleyz-dd9f8',
  storageBucket: 'pleyz-dd9f8.firebasestorage.app',
  messagingSenderId: '386766168723',
  appId: '1:386766168723:web:bffbdec0ad82394f64a366'
};
const app = getApps()[0] || initializeApp(config);
const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, 'asia-southeast1');
const status = document.getElementById('manager-status');
const grid = document.getElementById('manager-grid');
const list = document.getElementById('manager-list');
const detail = document.getElementById('manager-detail');
let tab = 'notifications';
let unsubscribe;
let selected;

function setStatus(text, error = false) {
  status.textContent = text;
  status.dataset.state = error ? 'error' : '';
}

function tabButton(name, active) {
  const button = document.getElementById(`manager-tab-${name}`);
  button.setAttribute('aria-selected', String(active));
}

function showDetail(title, body, actions = []) {
  detail.replaceChildren();
  detail.append(Object.assign(document.createElement('p'), { className: 'social-eyebrow', textContent: title }));
  const pre = document.createElement('pre');
  pre.textContent = body;
  detail.append(pre);
  if (actions.length) {
    const actionRow = document.createElement('div');
    actionRow.className = 'manager-actions';
    actions.forEach(([label, handler, danger]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      if (danger) button.dataset.state = 'danger';
      button.addEventListener('click', handler);
      actionRow.append(button);
    });
    detail.append(actionRow);
  }
}

async function loadContacts() {
  unsubscribe?.();
  unsubscribe = undefined;
  const snapshot = await getDocs(query(collection(db, 'contactMessages'), orderBy('createdAt', 'desc'), limit(100)));
  list.replaceChildren();
  if (snapshot.empty) {
    list.append(Object.assign(document.createElement('p'), { className: 'social-empty', textContent: 'No contact messages.' }));
    return;
  }
  snapshot.docs.forEach(contactDoc => {
    const data = contactDoc.data();
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'manager-item';
    item.append(
      Object.assign(document.createElement('strong'), { textContent: data.topic || 'Contact message' }),
      Object.assign(document.createElement('small'), { textContent: `${data.name || 'Unknown'} — ${data.email || ''}` })
    );
    item.addEventListener('click', () => {
      selected = { id: contactDoc.id, ...data };
      showDetail('Contact message', `Name: ${data.name || ''}\nEmail: ${data.email || ''}\nTopic: ${data.topic || ''}\n\n${data.message || ''}`, [
        ['Mark resolved', async () => {
          const explanation = window.prompt('Explain what was fixed or include an update for the sender:', '') || '';
          await httpsCallable(functions, 'resolvePleyzContact')({
            contactId: contactDoc.id,
            explanation
          });
          setStatus('Contact marked resolved.');
        }]
      ]);
    });
    list.append(item);
  });
}

async function loadReports() {
  unsubscribe?.();
  unsubscribe = undefined;
  const snapshot = await getDocs(query(collection(db, 'gameCommunityReports'), orderBy('createdAt', 'desc'), limit(100)));
  list.replaceChildren();
  if (snapshot.empty) {
    list.append(Object.assign(document.createElement('p'), { className: 'social-empty', textContent: 'No reports.' }));
    return;
  }
  snapshot.docs.forEach(reportDoc => {
    const data = reportDoc.data();
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'manager-item';
    item.append(
      Object.assign(document.createElement('strong'), { textContent: data.reason || 'Community report' }),
      Object.assign(document.createElement('small'), { textContent: `${data.gameId || ''} / ${data.messageId || ''}` })
    );
    item.addEventListener('click', async () => {
      selected = { id: reportDoc.id, ...data };
      showDetail('Community report', `Game: ${data.gameId || ''}\nMessage ID: ${data.messageId || ''}\nTarget UID: ${data.targetUid || ''}\nReason: ${data.reason || ''}\nReport detail: ${data.detail || ''}\n\nReported message:\n${data.reportedText || '(exact message unavailable)'}`, [
        ['Keep hidden', async () => {
          const explanation = window.prompt('Explain what was fixed or why this report was resolved:', '') || '';
          await httpsCallable(functions, 'resolvePleyzCommunityReport')({
            reportId: reportDoc.id,
            action: 'hide',
            explanation
          });
          setStatus('Message remains hidden for review.');
        }, true],
        ['Restore message', async () => {
          const explanation = window.prompt('Explain what was fixed or why this report was resolved:', '') || '';
          await httpsCallable(functions, 'resolvePleyzCommunityReport')({
            reportId: reportDoc.id,
            action: 'restore',
            explanation
          });
          setStatus('Message restored.');
        }]
      ]);
    });
    list.append(item);
  });
}

async function loadSocialPosts() {
  unsubscribe?.();
  unsubscribe = undefined;
  const snapshot = await getDocs(query(collection(db, 'socialPostSubmissions'), orderBy('createdAt', 'desc'), limit(100)));
  list.replaceChildren();
  if (snapshot.empty) {
    list.append(Object.assign(document.createElement('p'), { className: 'social-empty', textContent: 'No social post submissions.' }));
    return;
  }
  snapshot.docs.forEach(postDoc => {
    const data = postDoc.data();
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'manager-item';
    item.append(
      Object.assign(document.createElement('strong'), { textContent: `${data.platform || 'Social'} — ${data.status || 'pending'}` }),
      Object.assign(document.createElement('small'), { textContent: data.postUrl || '' })
    );
    item.addEventListener('click', () => {
      selected = { id: postDoc.id, ...data };
      const actions = data.status === 'pending' ? [
        ['Accept (+125)', async () => {
          const explanation = window.prompt('Add an optional verification note for the sender:', '') || '';
          await httpsCallable(functions, 'resolvePleyzSocialPost')({
            submissionId: postDoc.id,
            decision: 'accepted',
            explanation
          });
          setStatus('Social post accepted and 125 PleyZ Score awarded.');
        }],
        ['Decline', async () => {
          const explanation = window.prompt('Explain why this post was declined:', '') || '';
          await httpsCallable(functions, 'resolvePleyzSocialPost')({
            submissionId: postDoc.id,
            decision: 'declined',
            explanation
          });
          setStatus('Social post declined.');
        }, true]
      ] : [];
      showDetail('Social post submission',
        `Player UID: ${data.uid || ''}\nPlatform: ${data.platform || ''}\nStatus: ${data.status || 'pending'}\nPost: ${data.postUrl || ''}\nMonth: ${data.monthKey || ''}\nResolution: ${data.explanation || ''}`,
        actions);
    });
    list.append(item);
  });
}

function loadNotifications() {
  unsubscribe?.();
  const notificationsQuery = query(collection(db, 'managerNotifications'), orderBy('createdAt', 'desc'), limit(100));
  unsubscribe = onSnapshot(notificationsQuery, snapshot => {
    list.replaceChildren();
    if (snapshot.empty) {
      list.append(Object.assign(document.createElement('p'), { className: 'social-empty', textContent: 'No manager notifications.' }));
      return;
    }
    snapshot.docs.forEach(notificationDoc => {
      const data = notificationDoc.data();
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'manager-item';
      item.setAttribute('aria-current', String(selected?.id === notificationDoc.id));
      item.append(
        Object.assign(document.createElement('strong'), { textContent: data.title || 'PleyZ notification' }),
        Object.assign(document.createElement('small'), { textContent: data.detail || '' })
      );
      item.addEventListener('click', async () => {
        selected = { id: notificationDoc.id, ...data };
        showDetail(data.kind === 'report'
          ? 'Report notification'
          : data.kind === 'social-post'
            ? 'Social post notification'
            : 'Contact notification', data.detail || '', [
          ['Mark resolved', async () => {
            await updateDoc(doc(db, 'managerNotifications', notificationDoc.id), {
              status: 'resolved',
              readAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
            setStatus('Notification resolved.');
          }],
          ['Open inbox item', async () => {
            if (data.kind === 'contact') {
              tab = 'contacts';
              tabButton('contacts', true);
              tabButton('notifications', false);
              tabButton('reports', false);
              tabButton('social', false);
              await loadContacts();
            } else if (data.kind === 'social-post') {
              tab = 'social';
              tabButton('social', true);
              tabButton('notifications', false);
              tabButton('contacts', false);
              tabButton('reports', false);
              await loadSocialPosts();
            } else {
              tab = 'reports';
              tabButton('reports', true);
              tabButton('notifications', false);
              tabButton('contacts', false);
              await loadReports();
            }
          }]
        ]);
      });
      list.append(item);
    });
  }, error => {
    setStatus(error.message || 'Manager notifications could not be loaded.', true);
  });
}

async function setTab(nextTab) {
  tab = nextTab;
  selected = undefined;
  detail.replaceChildren(Object.assign(document.createElement('p'), { className: 'social-empty', textContent: 'Select an inbox item.' }));
  tabButton('notifications', tab === 'notifications');
  tabButton('contacts', tab === 'contacts');
  tabButton('reports', tab === 'reports');
  tabButton('social', tab === 'social');
  if (tab === 'contacts') await loadContacts();
  else if (tab === 'reports') await loadReports();
  else if (tab === 'social') await loadSocialPosts();
  else loadNotifications();
}

document.getElementById('manager-tab-notifications').addEventListener('click', () => setTab('notifications'));
document.getElementById('manager-tab-contacts').addEventListener('click', () => setTab('contacts'));
document.getElementById('manager-tab-reports').addEventListener('click', () => setTab('reports'));
document.getElementById('manager-tab-social').addEventListener('click', () => setTab('social'));

await auth.authStateReady();
const user = auth.currentUser;
const email = user?.email?.toLowerCase() || '';
if (!user || !MANAGER_EMAILS.has(email)) {
  setStatus('Manager access is restricted to an approved PleyZ manager account.', true);
  grid.hidden = true;
} else {
  grid.hidden = false;
  setStatus(`Signed in as ${email}.`);
  loadNotifications();
}
