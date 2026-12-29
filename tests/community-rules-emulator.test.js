const test = require('node:test');
const assert = require('node:assert/strict');

const projectId = 'demo-pleyz';
const emulatorAvailable = Boolean(
  process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST
);

function documentName(path) {
  return `projects/${projectId}/databases/(default)/documents/${path}`;
}

function encodeFields(data) {
  return Object.fromEntries(Object.entries(data).map(([key, value]) => {
    if (typeof value === 'string') return [key, { stringValue: value }];
    if (typeof value === 'number') return [key, { integerValue: String(value) }];
    if (typeof value === 'boolean') return [key, { booleanValue: value }];
    if (value === null) return [key, { nullValue: 'NULL_VALUE' }];
    throw new TypeError(`Unsupported Firestore emulator test value for ${key}.`);
  }));
}

function createWrite(path, data, timestampFields = []) {
  const write = {
    update: { name: documentName(path), fields: encodeFields(data) },
    currentDocument: { exists: false }
  };
  if (timestampFields.length) {
    write.updateTransforms = timestampFields.map(fieldPath => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME'
    }));
  }
  return write;
}

function updateWrite(path, data, timestampFields = []) {
  const write = {
    update: { name: documentName(path), fields: encodeFields(data) },
    updateMask: { fieldPaths: Object.keys(data) }
  };
  if (timestampFields.length) {
    write.updateTransforms = timestampFields.map(fieldPath => ({
      fieldPath,
      setToServerValue: 'REQUEST_TIME'
    }));
  }
  return write;
}

async function postJson(url, body, idToken) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(idToken ? { authorization: `Bearer ${idToken}` } : {})
    },
    body: JSON.stringify(body)
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

async function signUp({ email, password } = {}) {
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  const account = await postJson(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
    { ...(email ? { email, password } : {}), returnSecureToken: true }
  );
  return { uid: account.localId, idToken: account.idToken };
}

async function commit(writes, idToken) {
  return postJson(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${projectId}/databases/(default)/documents:commit`,
    { writes },
    idToken
  );
}

async function readDocument(path, idToken) {
  const response = await fetch(
    `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/${documentName(path)}`,
    { headers: { authorization: `Bearer ${idToken}` } }
  );
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text}`);
  return JSON.parse(text);
}

test('community writes enforce text chat, private poll votes, social likes, and four-report hiding', {
  skip: !emulatorAvailable
}, async () => {
  const guest = await signUp();
  const otherGuest = await signUp();
  const reporters = await Promise.all(Array.from({ length: 4 }, (_, index) => signUp({
    email: `reporter-${index}@example.test`,
    password: 'test-password-123'
  })));
  const gameId = 'community-rules-test';
  const messageId = 'reported-message';
  const messagePath = `gameChats/${gameId}/messages/${messageId}`;
  const ratePath = `communityRateLimits/${guest.uid}`;

  await commit([
    createWrite(messagePath, {
      uid: guest.uid,
      alias: 'Anonymous',
      identityMode: 'anonymous',
      text: 'A friendly test message',
      replyToMessageId: '',
      replyToUid: '',
      replyToAlias: '',
      replyToText: '',
      reportCount: 0,
      moderationStatus: 'visible'
    }, ['createdAt']),
    createWrite(ratePath, {
      gameId,
      messageId,
      updatedAt: ''
    }, ['updatedAt'])
  ], guest.idToken);

  await assert.rejects(commit([
    createWrite(`gameChats/${gameId}/messages/gif-message`, {
      uid: otherGuest.uid,
      alias: 'Anonymous',
      identityMode: 'anonymous',
      text: 'Legacy attachment payload',
      gifPath: `community-gifs/${gameId}/${otherGuest.uid}/reaction.gif`,
      replyToMessageId: '',
      replyToUid: '',
      replyToAlias: '',
      replyToText: '',
      reportCount: 0,
      moderationStatus: 'visible'
    }, ['createdAt']),
    createWrite(`communityRateLimits/${otherGuest.uid}`, {
      gameId,
      messageId: 'gif-message',
      updatedAt: ''
    }, ['updatedAt'])
  ], otherGuest.idToken), /403|PERMISSION_DENIED|permission denied/i);
  await assert.rejects(commit([
    updateWrite(messagePath, { reportCount: 1, moderationStatus: 'visible' }),
    createWrite(`gameCommunityReports/${otherGuest.uid}_${messageId}`, {
      reporterUid: otherGuest.uid,
      targetUid: guest.uid,
      gameId,
      messageId,
      reason: 'other',
      detail: '',
      createdAt: ''
    }, ['createdAt'])
  ], otherGuest.idToken), /403|PERMISSION_DENIED|permission denied/i);

  await commit([
    createWrite(`communityFeaturePolls/private-chat/votes/${guest.uid}`, {
      vote: 'yes',
      createdAt: '',
      updatedAt: ''
    }, ['createdAt', 'updatedAt'])
  ], guest.idToken);
  const votePath = `communityFeaturePolls/private-chat/votes/${guest.uid}`;
  await commit([
    updateWrite(votePath, { vote: 'no', updatedAt: '' }, ['updatedAt'])
  ], guest.idToken);
  assert.equal((await readDocument(votePath, guest.idToken)).fields.vote.stringValue, 'no');

  const replyId = 'reply-message';
  const replyNotificationId = replyId;
  await commit([
    createWrite(`gameChats/${gameId}/messages/${replyId}`, {
      uid: reporters[1].uid,
      alias: 'Anonymous',
      identityMode: 'anonymous',
      text: 'A friendly reply',
      replyToMessageId: messageId,
      replyToUid: guest.uid,
      replyToAlias: 'Anonymous',
      replyToText: 'A friendly test message',
      reportCount: 0,
      moderationStatus: 'visible'
    }, ['createdAt']),
    createWrite(`communityRateLimits/${reporters[1].uid}`, {
      gameId,
      messageId: replyId,
      updatedAt: ''
    }, ['updatedAt']),
    createWrite(`communityNotifications/${guest.uid}/items/${replyNotificationId}`, {
      type: 'chat-reply',
      actorUid: reporters[1].uid,
      actorAlias: 'Anonymous',
      gameId,
      gamePath: '/moto-road-rash.html',
      messageId: replyId,
      reviewUid: '',
      createdAt: '',
      readAt: null
    }, ['createdAt'])
  ], reporters[1].idToken);

  const reviewPath = `gameReviews/${gameId}/entries/${guest.uid}`;
  await commit([
    createWrite(reviewPath, {
      alias: 'Anonymous',
      identityMode: 'anonymous',
      rating: 5,
      comment: 'A helpful test review',
      createdAt: '',
      updatedAt: ''
    }, ['createdAt', 'updatedAt'])
  ], guest.idToken);

  const liker = reporters[0];
  const notificationId = 'review-like-notification';
  await commit([
    createWrite(`${reviewPath}/likes/${liker.uid}`, {
      alias: 'Anonymous',
      identityMode: 'anonymous',
      notificationId,
      createdAt: ''
    }, ['createdAt']),
    createWrite(`communityReviewLikeCounts/${gameId}/entries/${guest.uid}`, {
      count: 1,
      updatedAt: ''
    }, ['updatedAt']),
    createWrite(`communityNotifications/${guest.uid}/items/${notificationId}`, {
      type: 'review-like',
      actorUid: liker.uid,
      actorAlias: 'Anonymous',
      gameId,
      gamePath: '/moto-road-rash.html',
      messageId: '',
      reviewUid: guest.uid,
      createdAt: '',
      readAt: null
    }, ['createdAt'])
  ], liker.idToken);
  const likePath = `${reviewPath}/likes/${liker.uid}`;
  const likeCountPath = `communityReviewLikeCounts/${gameId}/entries/${guest.uid}`;
  await commit([
    {
      delete: documentName(likePath),
      currentDocument: { exists: true }
    },
    updateWrite(likeCountPath, { count: 0, updatedAt: '' }, ['updatedAt'])
  ], liker.idToken);

  for (const [index, reporter] of reporters.entries()) {
    const reportCount = index + 1;
    await commit([
      updateWrite(messagePath, {
        reportCount,
        moderationStatus: reportCount === 4 ? 'hiddenPendingReview' : 'visible'
      }),
      createWrite(`gameCommunityReports/${reporter.uid}_${messageId}`, {
        reporterUid: reporter.uid,
        targetUid: guest.uid,
        gameId,
        messageId,
        reason: 'other',
        detail: '',
        createdAt: ''
      }, ['createdAt'])
    ], reporter.idToken);
  }

  const hiddenMessage = await readDocument(messagePath, guest.idToken);
  assert.equal(hiddenMessage.fields.reportCount.integerValue, '4');
  assert.equal(hiddenMessage.fields.moderationStatus.stringValue, 'hiddenPendingReview');
});
