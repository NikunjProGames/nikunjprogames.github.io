import { getApps, initializeApp } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js';
import {
  collection, doc, getDoc, getDocs, getFirestore, limit, onSnapshot,
  orderBy, query, serverTimestamp, updateDoc
} from 'https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js';

const MANAGER_EMAILS = new Set([
  'nikunjlui@gmail.com',
  'nikunjprogames@gmail.com',
  'proestese@gmail.com',
  'nikunjhjjjlui@gmail.com'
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
          await updateDoc(doc(db, 'contactMessages', contactDoc.id), {
            status: 'resolved',
            readAt: serverTimestamp(),
            updatedAt: serverTimestamp()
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
      showDetail('Community report', `Game: ${data.gameId || ''}\nMessage ID: ${data.messageId || ''}\nTarget UID: ${data.targetUid || ''}\nReason: ${data.reason || ''}\n\n${data.detail || ''}`, [
        ['Keep hidden', async () => {
          await updateDoc(doc(db, 'gameChats', data.gameId, 'messages', data.messageId), { moderationStatus: 'hiddenPendingReview' });
          setStatus('Message remains hidden for review.');
        }, true],
        ['Restore message', async () => {
          await updateDoc(doc(db, 'gameChats', data.gameId, 'messages', data.messageId), { moderationStatus: 'visible' });
          setStatus('Message restored.');
        }]
      ]);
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
        showDetail(data.kind === 'report' ? 'Report notification' : 'Contact notification', data.detail || '', [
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
              await loadContacts();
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
  if (tab === 'contacts') await loadContacts();
  else if (tab === 'reports') await loadReports();
  else loadNotifications();
}

document.getElementById('manager-tab-notifications').addEventListener('click', () => setTab('notifications'));
document.getElementById('manager-tab-contacts').addEventListener('click', () => setTab('contacts'));
document.getElementById('manager-tab-reports').addEventListener('click', () => setTab('reports'));

await auth.authStateReady();
const user = auth.currentUser;
const email = user?.email?.toLowerCase() || '';
if (!user || !MANAGER_EMAILS.has(email) || user.emailVerified !== true) {
  setStatus('Manager access is restricted to a verified PleyZ manager account.', true);
  grid.hidden = true;
} else {
  grid.hidden = false;
  setStatus(`Signed in as ${email}.`);
  loadNotifications();
}
