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
    if (Array.isArray(value) && value.every(item => typeof item === 'string')) {
      return [key, { arrayValue: { values: value.map(item => ({ stringValue: item })) } }];
    }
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

test('community writes enforce text chat, social likes, and four-report hiding', {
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

test('friend requests require opt-in and private conversations require an accepted friendship', {
  skip: !emulatorAvailable
}, async () => {
  const sender = await signUp({ email: 'friend-sender@example.test', password: 'test-password-123' });
  const recipient = await signUp({ email: 'friend-recipient@example.test', password: 'test-password-123' });
  const outsider = await signUp({ email: 'friend-outsider@example.test', password: 'test-password-123' });
  const senderUsername = 'Sender One';
  const recipientUsername = 'Recipient One';

  async function createProfile(account, username, allowFriendRequests = true) {
    const usernameKey = username.toLocaleLowerCase('en-US');
    await commit([
      createWrite(`users/${account.uid}`, {
        email: `${usernameKey.replaceAll(' ', '-')}@example.test`,
        username,
        usernameKey,
        createdAt: '',
        pleyzScore: 0,
        gamesPlayed: 0,
        profileVisibility: 'private',
        allowFriendRequests
      }, ['createdAt']),
      createWrite(`leaderboard/${account.uid}`, {
        uid: account.uid,
        username,
        pleyzScore: 0,
        gamesPlayed: 0,
        updatedAt: ''
      }, ['updatedAt'])
    ], account.idToken);
    await commit([
      createWrite(`communityProfiles/${account.uid}`, {
        uid: account.uid,
        username: '',
        profileVisibility: 'private',
        allowFriendRequests,
        pleyzScore: 0,
        gamesPlayed: 0,
        joinedAt: '',
        updatedAt: ''
      }, ['joinedAt', 'updatedAt']),
      createWrite(`communityUsernameLookup/${usernameKey}`, {
        uid: account.uid,
        allowFriendRequests,
        updatedAt: ''
      }, ['updatedAt'])
    ], 'owner');
  }

  await Promise.all([
    createProfile(sender, senderUsername),
    createProfile(recipient, recipientUsername, false)
  ]);

  const requestPath = `communityFriendRequests/${recipient.uid}/items/${sender.uid}`;
  const notificationPath = `communityNotifications/${recipient.uid}/items/${sender.uid}`;
  const requestData = {
    senderUid: sender.uid,
    senderUsername,
    recipientUid: recipient.uid,
    requestId: sender.uid,
    status: 'pending',
    createdAt: '',
    updatedAt: ''
  };
  const notificationData = {
    type: 'friend-request',
    actorUid: sender.uid,
    actorAlias: senderUsername,
    gameId: 'social',
    gamePath: '/messages.html?tab=requests',
    messageId: sender.uid,
    reviewUid: '',
    createdAt: '',
    readAt: null
  };

  await assert.rejects(commit([
    createWrite(requestPath, requestData, ['createdAt', 'updatedAt']),
    createWrite(notificationPath, notificationData, ['createdAt'])
  ], sender.idToken), /403|PERMISSION_DENIED|permission denied/i);
  await commit([
    updateWrite(`users/${recipient.uid}`, {
      allowFriendRequests: true
    }),
    updateWrite(`communityUsernameLookup/${recipientUsername.toLocaleLowerCase('en-US')}`, {
      allowFriendRequests: true,
      updatedAt: ''
    }, ['updatedAt'])
  ], recipient.idToken);

  await assert.rejects(commit([
    createWrite(requestPath, requestData, ['createdAt', 'updatedAt'])
  ], sender.idToken), /403|PERMISSION_DENIED|permission denied/i);
  await commit([
    createWrite(requestPath, requestData, ['createdAt', 'updatedAt']),
    createWrite(notificationPath, notificationData, ['createdAt'])
  ], sender.idToken);

  const friendshipWrites = [
    updateWrite(requestPath, { status: 'accepted', updatedAt: '' }, ['updatedAt']),
    createWrite(`communityFriends/${sender.uid}/items/${recipient.uid}`, {
      friendUid: recipient.uid,
      friendUsername: recipientUsername,
      requestId: sender.uid,
      createdAt: ''
    }, ['createdAt']),
    createWrite(`communityFriends/${recipient.uid}/items/${sender.uid}`, {
      friendUid: sender.uid,
      friendUsername: senderUsername,
      requestId: sender.uid,
      createdAt: ''
    }, ['createdAt']),
    { delete: documentName(notificationPath), currentDocument: { exists: true } }
  ];
  await commit(friendshipWrites, recipient.idToken);

  const conversationId = [sender.uid, recipient.uid].sort().join('_');
  const conversationPath = `privateConversations/${conversationId}`;
  await commit([
    createWrite(conversationPath, {
      participants: [sender.uid, recipient.uid].sort(),
      createdAt: '',
      updatedAt: ''
    }, ['createdAt', 'updatedAt'])
  ], sender.idToken);
  await commit([
    createWrite(`${conversationPath}/messages/hello`, {
      senderUid: sender.uid,
      text: 'Hello there',
      gameId: '95',
      createdAt: ''
    }, ['createdAt'])
  ], sender.idToken);

  assert.equal((await readDocument(`${conversationPath}/messages/hello`, recipient.idToken))
    .fields.text.stringValue, 'Hello there');
  await assert.rejects(
    readDocument(`${conversationPath}/messages/hello`, outsider.idToken),
    /403|PERMISSION_DENIED|permission denied/i
  );
  await assert.rejects(commit([
    createWrite(`${conversationPath}/messages/outsider`, {
      senderUid: outsider.uid,
      text: 'Not a friend',
      gameId: '',
      createdAt: ''
    }, ['createdAt'])
  ], outsider.idToken), /403|PERMISSION_DENIED|permission denied/i);

  const blockPath = `communityBlocks/${recipient.uid}/items/${sender.uid}`;
  await commit([
    createWrite(blockPath, { blockedUid: sender.uid, createdAt: '' }, ['createdAt'])
  ], recipient.idToken);
  await assert.rejects(
    readDocument(`${conversationPath}/messages/hello`, sender.idToken),
    /403|PERMISSION_DENIED|permission denied/i
  );
  await assert.rejects(commit([
    createWrite(`${conversationPath}/messages/blocked`, {
      senderUid: sender.uid,
      text: 'This should not send',
      gameId: '',
      createdAt: ''
    }, ['createdAt'])
  ], sender.idToken), /403|PERMISSION_DENIED|permission denied/i);

  await commit([{
    delete: documentName(blockPath),
    currentDocument: { exists: true }
  }], recipient.idToken);
  assert.equal((await readDocument(`${conversationPath}/messages/hello`, sender.idToken))
    .fields.text.stringValue, 'Hello there');
});
