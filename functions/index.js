const { createHmac, createHash, randomUUID } = require("node:crypto");
const { Readable } = require("node:stream");
const Busboy = require("busboy");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, Timestamp, FieldValue, FieldPath } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { onDocumentCreated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const { HttpsError, onCall, onRequest } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const nodemailer = require("nodemailer");
const { Pool } = require("pg");
const {
  mergeLeaderboardDocuments,
  playerGamesPlayed,
  playerScore
} = require("./leaderboard-utils");
const {
  groupSurveyMoodVotes,
  normalizeSurveyAnswers,
  normalizeSurveyGames
} = require("./mood-survey-utils");

initializeApp();

const db = getFirestore();
const region = "asia-southeast1";
const databaseUrl = defineSecret("DATABASE_URL");
const smtpHost = defineSecret("SMTP_HOST");
const smtpPort = defineSecret("SMTP_PORT");
const smtpUser = defineSecret("SMTP_USER");
const smtpPassword = defineSecret("SMTP_PASSWORD");
const smtpFrom = defineSecret("SMTP_FROM");
const submissionRecipient = defineSecret("GAME_SUBMISSION_TO");
const submissionRateLimitKey = defineSecret("SUBMISSION_RATE_LIMIT_KEY");
let feedbackPool;
const maximumSubmissionBytes = 10 * 1024 * 1024;

function requireUser(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in to use the leaderboard.");
  return request.auth;
}

function cleanUsername(value, auth) {
  const fallback = auth.token.name || auth.token.email?.split("@")[0] || "Player";
  const username = String(value || fallback).trim().slice(0, 40);
  return username || "Player";
}

function usernameKey(username) {
  return String(username).trim().toLocaleLowerCase("en-US");
}

async function ensureProfile(uid, email, username, requestedVisibility, requestedAllowFriendRequests) {
  const userRef = db.collection("users").doc(uid);
  const leaderboardRef = db.collection("leaderboard").doc(uid);
  const communityProfileRef = db.collection("communityProfiles").doc(uid);
  const usernameRef = db.collection("communityUsernameLookup").doc(usernameKey(username));

  return db.runTransaction(async transaction => {
    const [userSnapshot, , usernameSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(leaderboardRef),
      transaction.get(usernameRef)
    ]);
    const profile = userSnapshot.data() || {};
    const now = Timestamp.now();
    const profileVisibility = requestedVisibility === "public" || requestedVisibility === "private"
      ? requestedVisibility
      : (profile.profileVisibility === "public" || profile.profileVisibility === "private"
        ? profile.profileVisibility
        : "public");
    const allowFriendRequests = typeof requestedAllowFriendRequests === "boolean"
      ? requestedAllowFriendRequests
      : (typeof profile.allowFriendRequests === "boolean"
        ? profile.allowFriendRequests
        : profileVisibility === "public");
    const profileData = {
      email: email || profile.email || "",
      username,
      usernameKey: usernameKey(username),
      createdAt: profile.createdAt || now,
      pleyzScore: playerScore(profile),
      gamesPlayed: playerGamesPlayed(profile),
      profileVisibility,
      allowFriendRequests
    };

    if (profile.lastPlayed) profileData.lastPlayed = profile.lastPlayed;
    if (profile.moodSurveyRewardAt) profileData.moodSurveyRewardAt = profile.moodSurveyRewardAt;
    if (profile.moodSurveyActiveSessionId) {
      profileData.moodSurveyActiveSessionId = profile.moodSurveyActiveSessionId;
    }
    transaction.set(userRef, profileData);
    transaction.set(leaderboardRef, {
      uid,
      username,
      pleyzScore: profileData.pleyzScore,
      gamesPlayed: profileData.gamesPlayed,
      updatedAt: now
    });
    transaction.set(communityProfileRef, {
      uid,
      username: profileVisibility === "public" ? username : "",
      profileVisibility,
      allowFriendRequests,
      pleyzScore: profileData.pleyzScore,
      gamesPlayed: profileData.gamesPlayed,
      joinedAt: profileData.createdAt,
      updatedAt: now
    });
    const usernameAvailable = !usernameSnapshot.exists || usernameSnapshot.data().uid === uid;
    if (usernameAvailable) {
      transaction.set(usernameRef, { uid, allowFriendRequests, updatedAt: now });
    }
    return { usernameAvailable };
  });
}

exports.ensurePlayerProfile = onCall({ region }, async request => {
  const auth = requireUser(request);
  const visibility = request.data?.profileVisibility;
  if (visibility !== undefined && !["public", "private"].includes(visibility)) {
    throw new HttpsError("invalid-argument", "Profile visibility is invalid.");
  }
  if (request.data?.allowFriendRequests !== undefined
    && typeof request.data.allowFriendRequests !== "boolean") {
    throw new HttpsError("invalid-argument", "Friend request preference is invalid.");
  }
  const result = await ensureProfile(
    auth.uid,
    auth.token.email,
    cleanUsername(request.data?.username, auth),
    visibility,
    request.data?.allowFriendRequests
  );
  return { ok: true, usernameAvailable: result.usernameAvailable };
});

exports.syncCommunityProfile = onDocumentWritten({
  region,
  document: "users/{uid}"
}, async event => {
  const profile = event.data?.after.data();
  if (!profile) return;
  const uid = event.params.uid;
  const username = cleanUsername(profile.username, { token: {} });
  const profileVisibility = profile.profileVisibility === "private" ? "private" : "public";
  const now = Timestamp.now();
  const communityProfileRef = db.collection("communityProfiles").doc(uid);
  const usernameRef = db.collection("communityUsernameLookup").doc(usernameKey(username));
  await db.runTransaction(async transaction => {
    const usernameSnapshot = await transaction.get(usernameRef);
    transaction.set(communityProfileRef, {
      uid,
      username: profileVisibility === "public" ? username : "",
      profileVisibility,
      allowFriendRequests: typeof profile.allowFriendRequests === "boolean"
        ? profile.allowFriendRequests
        : profileVisibility === "public",
      pleyzScore: playerScore(profile),
      gamesPlayed: playerGamesPlayed(profile),
      joinedAt: profile.createdAt || now,
      updatedAt: now
    });
    if (!usernameSnapshot.exists || usernameSnapshot.data().uid === uid) {
      transaction.set(usernameRef, {
        uid,
        allowFriendRequests: typeof profile.allowFriendRequests === "boolean"
          ? profile.allowFriendRequests
          : profileVisibility === "public",
        updatedAt: now
      });
    }
  });
});

exports.fetchPleyzLeaderboard = onCall({ region }, async request => {
  const readAllDocuments = async collectionRef => {
    const documents = [];
    let cursor;
    while (true) {
      let page = collectionRef.orderBy(FieldPath.documentId()).limit(500);
      if (cursor) page = page.startAfter(cursor);
      const snapshot = await page.get();
      documents.push(...snapshot.docs);
      if (snapshot.size < 500) return documents;
      cursor = snapshot.docs[snapshot.docs.length - 1];
    }
  };

  const [leaderboardDocuments, profileDocuments] = await Promise.all([
    readAllDocuments(db.collection("leaderboard")),
    readAllDocuments(db.collection("users"))
  ]);
  const rankedEntries = mergeLeaderboardDocuments([...leaderboardDocuments, ...profileDocuments]);
  const currentUserIndex = request.auth
    ? rankedEntries.findIndex(entry => entry.uid === request.auth.uid)
    : -1;

  return {
    entries: rankedEntries.slice(0, 10),
    currentUserRank: currentUserIndex >= 0 ? currentUserIndex + 1 : null
  };
});

const moodSurveyRewardCooldownMs = 14 * 24 * 60 * 60 * 1000;
const moodSurveySessionLifetimeMs = 24 * 60 * 60 * 1000;

exports.startPleyzMoodSurvey = onCall({ region }, async request => {
  const auth = requireUser(request);
  let games;
  try {
    games = normalizeSurveyGames(request.data?.games);
  } catch (error) {
    throw new HttpsError("invalid-argument", error.message);
  }

  const userRef = db.collection("users").doc(auth.uid);
  const sessionId = randomUUID().replace(/-/g, "");
  const nowMs = Date.now();
  const createdAt = Timestamp.fromMillis(nowMs);
  const expiresAt = Timestamp.fromMillis(nowMs + moodSurveySessionLifetimeMs);
  return db.runTransaction(async transaction => {
    const profileSnapshot = await transaction.get(userRef);
    const profile = profileSnapshot.data() || {};
    const lastRewardAt = profile.moodSurveyRewardAt?.toMillis?.() || 0;
    if (nowMs - lastRewardAt < moodSurveyRewardCooldownMs) {
      return { eligible: false, nextEligibleAt: lastRewardAt + moodSurveyRewardCooldownMs };
    }

    const activeId = profile.moodSurveyActiveSessionId;
    if (typeof activeId === "string" && /^[a-f0-9]{32}$/.test(activeId)) {
      const activeRef = db.collection("moodSurveySessions").doc(activeId);
      const activeSnapshot = await transaction.get(activeRef);
      const active = activeSnapshot.data();
      if (activeSnapshot.exists && active?.uid === auth.uid
        && active.status === "active"
        && active.expiresAt?.toMillis?.() > nowMs) {
        return {
          eligible: true,
          sessionId: activeId,
          games: active.games,
          startedAt: active.createdAt?.toMillis?.() || nowMs,
          expiresAt: active.expiresAt.toMillis()
        };
      }
    }

    const sessionRef = db.collection("moodSurveySessions").doc(sessionId);
    transaction.create(sessionRef, {
      uid: auth.uid,
      games,
      status: "active",
      createdAt,
      expiresAt
    });
    transaction.set(userRef, { moodSurveyActiveSessionId: sessionId }, { merge: true });
    return { eligible: true, sessionId, games, startedAt: nowMs, expiresAt: expiresAt.toMillis() };
  });
});

exports.submitPleyzMoodSurvey = onCall({ region }, async request => {
  const auth = requireUser(request);
  const sessionId = String(request.data?.sessionId || "");
  if (!/^[a-f0-9]{32}$/.test(sessionId)) {
    throw new HttpsError("invalid-argument", "The survey session is invalid.");
  }

  const sessionRef = db.collection("moodSurveySessions").doc(sessionId);
  const userRef = db.collection("users").doc(auth.uid);
  const leaderboardRef = db.collection("leaderboard").doc(auth.uid);
  const responseRef = db.collection("moodSurveyResponses").doc(sessionId);
  const submittedAt = Timestamp.now();
  return db.runTransaction(async transaction => {
    const [sessionSnapshot, profileSnapshot, leaderboardSnapshot] = await Promise.all([
      transaction.get(sessionRef),
      transaction.get(userRef),
      transaction.get(leaderboardRef)
    ]);
    const session = sessionSnapshot.data();
    if (!sessionSnapshot.exists || session?.uid !== auth.uid) {
      throw new HttpsError("not-found", "This survey session could not be found.");
    }
    if (session.status === "completed") return { awarded: false, alreadyCompleted: true };
    if (session.status !== "active" || session.expiresAt?.toMillis?.() <= submittedAt.toMillis()) {
      throw new HttpsError("failed-precondition", "This survey session has expired. Start a new survey.");
    }
    if (submittedAt.toMillis() - session.createdAt.toMillis() < 60_000) {
      throw new HttpsError("failed-precondition", "Please spend at least one minute reviewing the games.");
    }

    let answers;
    try {
      answers = normalizeSurveyAnswers(request.data?.answers, session.games);
    } catch (error) {
      throw new HttpsError("invalid-argument", error.message);
    }

    const profile = profileSnapshot.data() || {};
    const leaderboard = leaderboardSnapshot.data() || {};
    const lastRewardAt = profile.moodSurveyRewardAt?.toMillis?.() || 0;
    if (submittedAt.toMillis() - lastRewardAt < moodSurveyRewardCooldownMs) {
      throw new HttpsError("failed-precondition", "Your next PleyZ survey reward is not ready yet.");
    }
    const currentScore = Math.max(playerScore(profile), playerScore(leaderboard));
    const awardedPoints = 75;
    if (!Number.isSafeInteger(currentScore + awardedPoints)) {
      throw new HttpsError("failed-precondition", "Your PleyZ Score cannot be updated safely.");
    }
    const username = cleanUsername(profile.username || leaderboard.username, auth);
    const moodVotes = groupSurveyMoodVotes(answers);
    const aggregateEntries = Object.entries(moodVotes).flatMap(([mood, gameIds]) => (
      gameIds.map(gameId => ({
        mood,
        gameId,
        reference: db.collection("moodDiscoveryAggregates").doc(mood)
          .collection("games").doc(gameId)
      }))
    ));
    const aggregateSnapshots = await Promise.all(
      aggregateEntries.map(({ reference }) => transaction.get(reference))
    );

    transaction.create(responseRef, {
      uid: auth.uid,
      games: session.games,
      answers,
      pointsAwarded: awardedPoints,
      submittedAt
    });
    transaction.update(sessionRef, { status: "completed", completedAt: submittedAt });
    transaction.set(userRef, {
      username,
      pleyzScore: currentScore + awardedPoints,
      gamesPlayed: Math.max(playerGamesPlayed(profile), playerGamesPlayed(leaderboard)),
      moodSurveyRewardAt: submittedAt,
      moodSurveyActiveSessionId: FieldValue.delete()
    }, { merge: true });
    transaction.set(leaderboardRef, {
      uid: auth.uid,
      username,
      pleyzScore: currentScore + awardedPoints,
      gamesPlayed: Math.max(playerGamesPlayed(profile), playerGamesPlayed(leaderboard)),
      updatedAt: submittedAt
    }, { merge: true });
    aggregateEntries.forEach(({ reference }, index) => {
      const snapshot = aggregateSnapshots[index];
      const count = Number(snapshot.data()?.count) || 0;
      if (!Number.isSafeInteger(count + 1)) {
        throw new HttpsError("failed-precondition", "A mood signal could not be updated safely.");
      }
      transaction.set(reference, {
        count: count + 1,
        updatedAt: submittedAt
      });
    });
    return { awarded: true, pointsAwarded: awardedPoints, pleyzScore: currentScore + awardedPoints };
  });
});

const MANAGER_EMAILS = new Set([
  "nikunjlui@gmail.com",
  "nikunjprogames@gmail.com",
  "proestese@gmail.com",
  "nikunjhjjjlui@gmail.com",
  "nikunjhhjjj@gmail.com"
]);
const SOCIAL_POST_PLATFORMS = new Set(["youtube", "instagram", "threads", "reddit", "x"]);

exports.submitPleyzSocialPost = onCall({ region }, async request => {
  const auth = requireUser(request);
  const platform = String(request.data?.platform || "").trim().toLowerCase();
  const postUrl = String(request.data?.postUrl || "").trim();
  let parsedUrl;
  try {
    parsedUrl = new URL(postUrl);
  } catch {
    throw new HttpsError("invalid-argument", "Enter a valid post link.");
  }
  if (!SOCIAL_POST_PLATFORMS.has(platform) || !["http:", "https:"].includes(parsedUrl.protocol)
    || postUrl.length > 2048) {
    throw new HttpsError("invalid-argument", "Choose a supported website and enter a valid post link.");
  }
  const now = Timestamp.now();
  const monthKey = now.toDate().toISOString().slice(0, 7);
  const limitRef = db.collection("socialPostLimits").doc(`${auth.uid}_${monthKey}`);
  const submissionRef = db.collection("socialPostSubmissions").doc();
  const remaining = await db.runTransaction(async transaction => {
    const limitSnapshot = await transaction.get(limitRef);
    const submittedCount = Number(limitSnapshot.data()?.submittedCount) || 0;
    if (submittedCount >= 3) {
      throw new HttpsError("failed-precondition", "You can submit up to 3 social posts per month.");
    }
    transaction.set(submissionRef, {
      uid: auth.uid,
      email: auth.token?.email || "",
      username: cleanUsername(auth.token?.name || auth.token?.email?.split("@")[0] || "Player", auth),
      platform,
      postUrl,
      monthKey,
      status: "pending",
      createdAt: now,
      updatedAt: now
    });
    transaction.set(limitRef, {
      uid: auth.uid,
      monthKey,
      submittedCount: submittedCount + 1,
      updatedAt: now
    }, { merge: true });
    transaction.set(db.collection("managerNotifications").doc(`social-${submissionRef.id}`), {
      kind: "social-post",
      referenceId: submissionRef.id,
      title: `Social post for review: ${platform}`,
      detail: `${postUrl}`,
      status: "open",
      readAt: null,
      createdAt: now
    });
    return 2 - submittedCount;
  });
  return { ok: true, submissionId: submissionRef.id, remaining };
});

exports.resolvePleyzContact = onCall({ region }, async request => {
  const email = String(request.auth?.token?.email || "").toLowerCase();
  if (!MANAGER_EMAILS.has(email)) {
    throw new HttpsError("permission-denied", "Only PleyZ managers can resolve contacts.");
  }
  const contactId = String(request.data?.contactId || "").trim();
  const explanation = String(request.data?.explanation || "").trim().slice(0, 1000);
  if (!contactId) throw new HttpsError("invalid-argument", "The contact message is invalid.");
  const contactRef = db.collection("contactMessages").doc(contactId);
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(contactRef);
    if (!snapshot.exists) throw new HttpsError("not-found", "This contact message could not be found.");
    const data = snapshot.data();
    const resolvedAt = Timestamp.now();
    transaction.update(contactRef, {
      status: "resolved",
      resolution: explanation,
      resolvedBy: email,
      readAt: resolvedAt,
      updatedAt: resolvedAt
    });
    transaction.update(db.collection("managerNotifications").doc(`contact-${contactId}`), {
      status: "resolved",
      resolution: explanation,
      readAt: resolvedAt,
      updatedAt: resolvedAt
    });
    if (data.contactUid) {
      transaction.set(db.collection("communityNotifications").doc(data.contactUid)
        .collection("items").doc(`contact-${contactId}`), {
        type: "contact-resolved",
        actorAlias: "PleyZ",
        gameId: "support",
        gamePath: "/contact-us.html",
        messageId: contactId,
        reviewUid: "",
        detail: `Your PleyZ message was resolved.${explanation ? ` ${explanation}` : ""}`,
        createdAt: resolvedAt,
        readAt: null
      });
    }
    return { ok: true };
  });
});

exports.resolvePleyzCommunityReport = onCall({ region }, async request => {
  const email = String(request.auth?.token?.email || "").toLowerCase();
  if (!MANAGER_EMAILS.has(email)) {
    throw new HttpsError("permission-denied", "Only PleyZ managers can resolve reports.");
  }
  const reportId = String(request.data?.reportId || "").trim();
  const action = String(request.data?.action || "").trim();
  const explanation = String(request.data?.explanation || "").trim().slice(0, 1000);
  if (!reportId || !["hide", "restore"].includes(action)) {
    throw new HttpsError("invalid-argument", "The report resolution is invalid.");
  }
  const reportRef = db.collection("gameCommunityReports").doc(reportId);
  return db.runTransaction(async transaction => {
    const reportSnapshot = await transaction.get(reportRef);
    if (!reportSnapshot.exists) throw new HttpsError("not-found", "This report could not be found.");
    const data = reportSnapshot.data();
    if (!data.gameId || !data.messageId || !data.reporterUid) {
      throw new HttpsError("failed-precondition", "This report is missing its target information.");
    }
    const messageRef = db.collection("gameChats").doc(data.gameId)
      .collection("messages").doc(data.messageId);
    const resolvedAt = Timestamp.now();
    transaction.update(messageRef, {
      moderationStatus: action === "hide" ? "hiddenPendingReview" : "visible"
    });
    transaction.update(reportRef, {
      status: "resolved",
      resolution: explanation,
      resolvedBy: email,
      resolvedAt,
      updatedAt: resolvedAt
    });
    transaction.update(db.collection("managerNotifications").doc(
      `report-${data.reporterUid}_${data.messageId}`
    ), {
      status: "resolved",
      resolution: explanation,
      readAt: resolvedAt,
      updatedAt: resolvedAt
    });
    transaction.set(db.collection("communityNotifications").doc(data.reporterUid)
      .collection("items").doc(`report-${reportId}`), {
      type: "report-resolved",
      actorAlias: "PleyZ",
      gameId: data.gameId,
      gamePath: "/",
      messageId: data.messageId,
      reviewUid: "",
      detail: action === "hide"
        ? `Your report was reviewed. The message remains hidden.${explanation ? ` ${explanation}` : ""}`
        : `Your report was reviewed and the message was restored.${explanation ? ` ${explanation}` : ""}`,
      createdAt: resolvedAt,
      readAt: null
    });
    return { ok: true };
  });
});

exports.resolvePleyzSocialPost = onCall({ region }, async request => {
  const email = String(request.auth?.token?.email || "").toLowerCase();
  if (!MANAGER_EMAILS.has(email)) {
    throw new HttpsError("permission-denied", "Only PleyZ managers can review social posts.");
  }
  const submissionId = String(request.data?.submissionId || "").trim();
  const decision = String(request.data?.decision || "").trim();
  const explanation = String(request.data?.explanation || "").trim().slice(0, 1000);
  if (!submissionId || !["accepted", "declined"].includes(decision)) {
    throw new HttpsError("invalid-argument", "The social post decision is invalid.");
  }
  const submissionRef = db.collection("socialPostSubmissions").doc(submissionId);
  const notificationRef = db.collection("communityNotifications");
  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(submissionRef);
    if (!snapshot.exists) throw new HttpsError("not-found", "This social post submission could not be found.");
    const data = snapshot.data();
    if (data.status !== "pending") return { ok: true, alreadyResolved: true };
    const accepted = decision === "accepted";
    if (accepted) {
      const userRef = db.collection("users").doc(data.uid);
      const leaderboardRef = db.collection("leaderboard").doc(data.uid);
      const [userSnapshot, leaderboardSnapshot] = await Promise.all([
        transaction.get(userRef),
        transaction.get(leaderboardRef)
      ]);
      const currentScore = Math.max(
        playerScore(userSnapshot.data() || {}),
        playerScore(leaderboardSnapshot.data() || {})
      );
      if (!Number.isSafeInteger(currentScore + 125)) {
        throw new HttpsError("failed-precondition", "This player's PleyZ Score cannot be updated safely.");
      }
      const username = cleanUsername(
        userSnapshot.data()?.username || leaderboardSnapshot.data()?.username || data.username,
        { uid: data.uid, token: {} }
      );
      const gamesPlayed = Math.max(
        playerGamesPlayed(userSnapshot.data() || {}),
        playerGamesPlayed(leaderboardSnapshot.data() || {})
      );
      transaction.set(userRef, {
        username,
        pleyzScore: currentScore + 125,
        gamesPlayed
      }, { merge: true });
      transaction.set(leaderboardRef, {
        uid: data.uid,
        username,
        pleyzScore: currentScore + 125,
        gamesPlayed,
        updatedAt: Timestamp.now()
      }, { merge: true });
    }
    const resolvedAt = Timestamp.now();
    transaction.update(submissionRef, {
      status: decision,
      explanation,
      resolvedBy: email,
      resolvedAt,
      updatedAt: resolvedAt
    });
    transaction.set(notificationRef.doc(data.uid).collection("items").doc(`social-${submissionId}`), {
      type: "social-post",
      actorAlias: "PleyZ",
      gameId: "social",
      gamePath: "/account.html",
      messageId: submissionId,
      reviewUid: "",
      detail: accepted
        ? `Accepted: +125 PleyZ Score.${explanation ? ` ${explanation}` : ""}`
        : `Declined.${explanation ? ` ${explanation}` : ""}`,
      createdAt: resolvedAt,
      readAt: null
    });
    transaction.update(db.collection("managerNotifications").doc(`social-${submissionId}`), {
      status: "resolved",
      decision,
      explanation,
      readAt: resolvedAt,
      updatedAt: resolvedAt
    });
    return { ok: true, accepted };
  });
});

const notificationCategories = ["newGames", "recommendations", "reminders"];
const notificationPreferencesRef = uid => db.collection("users").doc(uid)
  .collection("notificationPreferences").doc("settings");
const notificationTokensRef = uid => db.collection("users").doc(uid)
  .collection("notificationTokens");

function cleanPushToken(value) {
  if (typeof value !== "string" || value.length < 20 || value.length > 4096) {
    throw new HttpsError("invalid-argument", "The push subscription is invalid.");
  }
  return value;
}

exports.savePleyzNotificationPreferences = onCall({ region }, async request => {
  const auth = requireUser(request);
  const input = request.data || {};
  const categories = input.categories;
  if (!categories || typeof categories !== "object"
    || Object.keys(categories).some(key => !notificationCategories.includes(key))
    || notificationCategories.some(key => typeof categories[key] !== "boolean")) {
    throw new HttpsError("invalid-argument", "Notification categories are invalid.");
  }
  const reminderDays = Number(input.reminderDays);
  if (![7, 14, 21, 30, 60].includes(reminderDays) || typeof input.pushEnabled !== "boolean") {
    throw new HttpsError("invalid-argument", "Notification preferences are invalid.");
  }

  const preferencesRef = notificationPreferencesRef(auth.uid);
  const previousPreferences = await preferencesRef.get();
  const previous = previousPreferences.data() || {};
  const startsRecommendationSchedule = input.pushEnabled && categories.recommendations
    && (previous.pushEnabled !== true || previous.categories?.recommendations !== true);
  await preferencesRef.set({
    categories,
    pushEnabled: input.pushEnabled,
    reminderDays,
    ...(startsRecommendationSchedule
      ? { recommendationScheduleStartedAt: Timestamp.now() }
      : {}),
    updatedAt: Timestamp.now()
  }, { merge: true });
  return { ok: true };
});

exports.savePleyzNotificationRecommendations = onCall({ region }, async request => {
  const auth = requireUser(request);
  const items = request.data?.items;
  if (!Array.isArray(items) || items.length > 3 || items.some(item =>
    !item || typeof item.name !== "string" || !item.name.trim() || item.name.length > 120
    || typeof item.href !== "string" || !/^\/(?!\/)[A-Za-z0-9._/-]{1,240}$/.test(item.href)
  )) {
    throw new HttpsError("invalid-argument", "The recommendation list is invalid.");
  }

  const preferences = notificationPreferencesRef(auth.uid);
  const snapshot = await preferences.get();
  if (!snapshot.exists
    || snapshot.data().pushEnabled !== true
    || snapshot.data().categories?.recommendations !== true) {
    return { saved: false };
  }
  await preferences.update({
    recommendationGames: items.map(item => ({ name: item.name.trim(), href: item.href })),
    recommendationsUpdatedAt: Timestamp.now(),
    recommendationScheduleStartedAt: snapshot.data().recommendationScheduleStartedAt || Timestamp.now()
  });
  return { saved: true };
});

exports.savePleyzNotificationToken = onCall({ region }, async request => {
  const auth = requireUser(request);
  const token = cleanPushToken(request.data?.token);
  const preferences = await notificationPreferencesRef(auth.uid).get();
  if (!preferences.exists || preferences.data().pushEnabled !== true) {
    throw new HttpsError("failed-precondition", "Enable push notifications before saving a device.");
  }
  const tokenId = createHash("sha256").update(token).digest("hex");
  await notificationTokensRef(auth.uid).doc(tokenId).set({
    token,
    updatedAt: Timestamp.now()
  }, { merge: true });
  return { ok: true };
});

exports.removePleyzNotificationToken = onCall({ region }, async request => {
  const auth = requireUser(request);
  const token = cleanPushToken(request.data?.token);
  const tokenId = createHash("sha256").update(token).digest("hex");
  await notificationTokensRef(auth.uid).doc(tokenId).delete();
  return { ok: true };
});

exports.publishPleyzNewGame = onCall({ region }, async request => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Only PleyZ administrators can publish game announcements.");
  }
  const gameId = String(request.data?.gameId || "");
  const name = String(request.data?.name || "").trim();
  const href = String(request.data?.href || "");
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(gameId)
    || !name || name.length > 120 || !/^\/(?!\/)[A-Za-z0-9._/-]{1,240}$/.test(href)) {
    throw new HttpsError("invalid-argument", "The game announcement is invalid.");
  }
  const announcementRef = db.collection("notificationAnnouncements").doc(gameId);
  try {
    await announcementRef.create({ gameId, name, href, createdAt: Timestamp.now() });
  } catch (error) {
    if (error.code === 6 || error.code === "already-exists") return { ok: true, duplicate: true };
    throw error;
  }
  return { ok: true, duplicate: false };
});

async function sendPleyzPushToUser() {
  // Game-update push notifications are disabled; social activity remains in-app.
  return 0;
}

async function sendPleyzNewGameToUser(uid, announcement) {
  const preferencesRef = notificationPreferencesRef(uid);
  const now = Date.now();
  const claimed = await db.runTransaction(async transaction => {
    const snapshot = await transaction.get(preferencesRef);
    const preferences = snapshot.data() || {};
    const lastSentAt = preferences.lastNewGameNotificationAt?.toMillis?.() || 0;
    const leaseAt = preferences.newGameNotificationLeaseAt?.toMillis?.() || 0;
    if (preferences.pushEnabled !== true
      || preferences.categories?.newGames !== true
      || now - lastSentAt < 24 * 60 * 60 * 1000
      || now - leaseAt < 60 * 60 * 1000) return false;
    transaction.set(preferencesRef, {
      newGameNotificationLeaseAt: Timestamp.fromMillis(now)
    }, { merge: true });
    return true;
  });
  if (!claimed) return;

  try {
    const deliveredCount = await sendPleyzPushToUser(uid, {
      title: "New on PleyZ",
      body: `${announcement.name} is ready to play.`,
      href: announcement.href,
      tag: `pleyz-game-${announcement.gameId}`,
      category: "newGames"
    });
    await preferencesRef.update({
      ...(deliveredCount ? { lastNewGameNotificationAt: Timestamp.now() } : {}),
      newGameNotificationLeaseAt: FieldValue.delete()
    });
  } catch (error) {
    await preferencesRef.update({ newGameNotificationLeaseAt: FieldValue.delete() });
    throw error;
  }
}

exports.deliverPleyzNewGame = onDocumentCreated({
  region,
  document: "notificationAnnouncements/{gameId}"
}, async event => {
  const announcement = event.data?.data();
  if (!announcement) return;
  const subscribed = await db.collectionGroup("notificationPreferences")
    .where("pushEnabled", "==", true)
    .limit(1000)
    .get();
  for (const preference of subscribed.docs) {
    const data = preference.data();
    const uid = preference.ref.parent.parent?.id;
    if (!uid || data.categories?.newGames !== true) continue;
    await sendPleyzNewGameToUser(uid, announcement);
  }
});

exports.sendPleyzReturnReminders = onSchedule({
  region,
  schedule: "every day 10:00",
  timeZone: "Etc/UTC",
  maxInstances: 1
}, async () => {
  const now = Date.now();
  const preferences = await db.collectionGroup("notificationPreferences")
    .where("pushEnabled", "==", true)
    .limit(1000)
    .get();
  for (const preference of preferences.docs) {
    const data = preference.data();
    const uid = preference.ref.parent.parent?.id;
    if (!uid || data.categories?.reminders !== true) continue;
    const profile = await db.collection("users").doc(uid).get();
    if (!profile.exists) continue;
    const profileData = profile.data();
    const lastActive = profileData.lastPlayed || profileData.createdAt;
    if (!lastActive?.toMillis) continue;
    const inactiveDays = (now - lastActive.toMillis()) / 86_400_000;
    if (inactiveDays < Number(data.reminderDays || 7)) continue;
    const lastReminderAt = data.lastReminderAt?.toMillis?.() || 0;
    const leaseAt = data.reminderLeaseAt?.toMillis?.() || 0;
    if (now - lastReminderAt < 14 * 86_400_000 || now - leaseAt < 3_600_000) continue;

    const claimed = await db.runTransaction(async transaction => {
      const current = await transaction.get(preference.ref);
      const currentData = current.data() || {};
      const currentReminder = currentData.lastReminderAt?.toMillis?.() || 0;
      const currentLease = currentData.reminderLeaseAt?.toMillis?.() || 0;
      if (currentData.pushEnabled !== true || currentData.categories?.reminders !== true
        || now - currentReminder < 14 * 86_400_000
        || now - currentLease < 3_600_000) return false;
      transaction.update(preference.ref, { reminderLeaseAt: Timestamp.fromMillis(now) });
      return true;
    });
    if (!claimed) continue;

    try {
      const deliveredCount = await sendPleyzPushToUser(uid, {
        title: "Your PleyZ Score misses you 🎮",
        body: "It's been a week since your last game. Your score and some games are ready whenever you are.",
        href: "/",
        tag: "pleyz-return-reminder",
        category: "reminders"
      });
      if (!deliveredCount) {
        await preference.ref.update({ reminderLeaseAt: FieldValue.delete() });
        continue;
      }
      await preference.ref.update({
        lastReminderAt: Timestamp.now(),
        reminderLeaseAt: FieldValue.delete()
      });
    } catch (error) {
      await preference.ref.update({ reminderLeaseAt: FieldValue.delete() });
      console.warn("PleyZ return reminder could not be delivered:", error.code || "unknown");
    }
  }
});

exports.sendPleyzRecommendationNotifications = onSchedule({
  region,
  schedule: "every day 10:30",
  timeZone: "Etc/UTC",
  maxInstances: 1
}, async () => {
  const now = Date.now();
  const preferences = await db.collectionGroup("notificationPreferences")
    .where("pushEnabled", "==", true)
    .limit(1000)
    .get();

  for (const preference of preferences.docs) {
    const data = preference.data();
    const uid = preference.ref.parent.parent?.id;
    const games = data.recommendationGames;
    if (!uid || data.categories?.recommendations !== true
      || !Array.isArray(games) || !games.length) continue;
    const lastSentAt = data.lastRecommendationNotificationAt?.toMillis?.()
      || data.recommendationScheduleStartedAt?.toMillis?.()
      || data.recommendationsUpdatedAt?.toMillis?.()
      || 0;
    const leaseAt = data.recommendationNotificationLeaseAt?.toMillis?.() || 0;
    if (now - lastSentAt < 14 * 86_400_000 || now - leaseAt < 3_600_000) continue;

    const claimed = await db.runTransaction(async transaction => {
      const current = await transaction.get(preference.ref);
      const currentData = current.data() || {};
      const currentLastSentAt = currentData.lastRecommendationNotificationAt?.toMillis?.()
        || currentData.recommendationScheduleStartedAt?.toMillis?.()
        || currentData.recommendationsUpdatedAt?.toMillis?.()
        || 0;
      const currentLeaseAt = currentData.recommendationNotificationLeaseAt?.toMillis?.() || 0;
      if (currentData.pushEnabled !== true
        || currentData.categories?.recommendations !== true
        || !Array.isArray(currentData.recommendationGames)
        || !currentData.recommendationGames.length
        || now - currentLastSentAt < 14 * 86_400_000
        || now - currentLeaseAt < 3_600_000) return false;
      transaction.update(preference.ref, {
        recommendationNotificationLeaseAt: Timestamp.fromMillis(now)
      });
      return true;
    });
    if (!claimed) continue;

    try {
      const current = await preference.ref.get();
      const currentData = current.data() || {};
      const currentGames = currentData.recommendationGames || [];
      const deliveredCount = await sendPleyzPushToUser(uid, {
        title: "Picked for you on PleyZ",
        body: `Try ${currentGames.map(game => game.name).join(", ")}—picked from your play and preferences.`,
        href: currentGames[0]?.href || "/",
        tag: "pleyz-personalized-recommendations",
        category: "recommendations"
      });
      if (!deliveredCount) {
        await preference.ref.update({
          recommendationNotificationLeaseAt: FieldValue.delete()
        });
        continue;
      }
      await preference.ref.update({
        lastRecommendationNotificationAt: Timestamp.now(),
        recommendationNotificationLeaseAt: FieldValue.delete()
      });
    } catch (error) {
      await preference.ref.update({
        recommendationNotificationLeaseAt: FieldValue.delete()
      });
      console.warn("PleyZ recommendation notification could not be delivered:", error.code || "unknown");
    }
  }
});

function submissionError(message) {
  const error = new Error(message);
  error.statusCode = 400;
  return error;
}

function parseSubmission(request) {
  return new Promise((resolve, reject) => {
    if (!Buffer.isBuffer(request.rawBody)) {
      reject(submissionError("Could not read the submitted form."));
      return;
    }

    let parser;
    try {
      parser = Busboy({
        headers: request.headers,
        limits: {
          fieldSize: 10_000,
          fields: 20,
          files: 2,
          fileSize: maximumSubmissionBytes
        }
      });
    } catch {
      reject(submissionError("Submit the form using the provided page."));
      return;
    }

    const fields = Object.create(null);
    const attachments = [];
    const attachmentNames = new Set();
    let totalFileBytes = 0;
    let parseFailure = null;
    const fail = message => { parseFailure ||= submissionError(message); };

    parser.on("field", (name, value, info) => {
      if (info.valueTruncated || Object.hasOwn(fields, name)) {
        fail("One of the form fields is too long or duplicated.");
        return;
      }
      fields[name] = value;
    });

    parser.on("file", (name, stream, info) => {
      if (!["Game File", "Game Thumbnail"].includes(name) || !info.filename) {
        stream.resume();
        if (info.filename) fail("The form contains an unexpected file.");
        return;
      }
      if (attachmentNames.has(name)) {
        stream.resume();
        fail("Only one file may be uploaded for each file field.");
        return;
      }
      attachmentNames.add(name);

      const extension = info.filename.split(".").pop().toLowerCase();
      const allowedExtensions = name === "Game File"
        ? ["html", "zip"]
        : ["png", "jpg", "jpeg", "webp"];
      if (!allowedExtensions.includes(extension)) {
        stream.resume();
        fail("A file has an unsupported file type.");
        return;
      }

      const chunks = [];
      stream.on("data", chunk => {
        totalFileBytes += chunk.length;
        if (totalFileBytes > maximumSubmissionBytes) {
          fail("The combined upload must be no larger than 10 MB.");
          return;
        }
        chunks.push(chunk);
      });
      stream.on("limit", () => fail("A file is larger than the 10 MB upload limit."));
      stream.on("end", () => {
        if (parseFailure) return;
        const safeName = info.filename
          .replace(/[^A-Za-z0-9._-]/g, "_")
          .slice(-100) || `submission.${extension}`;
        attachments.push({
          filename: safeName,
          content: Buffer.concat(chunks),
          contentType: name === "Game File"
            ? extension === "zip" ? "application/zip" : "text/html"
            : extension === "jpg" || extension === "jpeg"
            ? "image/jpeg"
            : extension === "webp" ? "image/webp" : "image/png"
        });
      });
      stream.on("error", () => fail("A file could not be read."));
    });

    parser.on("filesLimit", () => fail("Only a game file and one optional thumbnail may be uploaded."));
    parser.on("fieldsLimit", () => fail("The form contains too many fields."));
    parser.on("error", () => fail("The form could not be read."));
    parser.on("close", () => {
      if (parseFailure) reject(parseFailure);
      else resolve({ fields, attachments });
    });
    Readable.from([request.rawBody]).pipe(parser);
  });
}

async function allowSubmission(ipAddress, key) {
  const now = Timestamp.now();
  const windowMs = 60 * 60 * 1000;
  const keyHash = createHmac("sha256", key).update(ipAddress).digest("hex");
  const rateLimitRef = db.collection("submissionRateLimits").doc(keyHash);

  return db.runTransaction(async transaction => {
    const snapshot = await transaction.get(rateLimitRef);
    const previous = snapshot.data() || {};
    const windowStartedAt = previous.windowStartedAt?.toMillis() || 0;
    const inCurrentWindow = now.toMillis() - windowStartedAt < windowMs;
    const count = inCurrentWindow ? safeCount(previous.count) : 0;
    if (count >= 5) return false;

    transaction.set(rateLimitRef, {
      windowStartedAt: inCurrentWindow ? previous.windowStartedAt : now,
      count: count + 1,
      expiresAt: Timestamp.fromMillis(now.toMillis() + 24 * 60 * 60 * 1000)
    });
    return true;
  });
}

function readSubmissionFields(fields, attachments) {
  const field = (name, maximumLength, required = false) => {
    const value = String(fields[name] || "").trim();
    if (value.length > maximumLength || (required && !value)) {
      throw submissionError("Check the required fields and try again.");
    }
    return value;
  };

  if (fields.companyWebsite) throw submissionError("The submission was rejected.");
  if (fields.formType === "contact") {
    if (attachments.length) throw submissionError("Contact messages cannot include file uploads.");
    const topic = field("Inquiry Type", 40, true);
    if (![
      "General question",
      "Copyright complaint",
      "Report a problem",
      "Game removal request",
      "Account or privacy request",
      "Other inquiry"
    ].includes(topic)) {
      throw submissionError("Choose a valid contact topic.");
    }
    const contactEmail = field("Contact Email", 254, true);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail)) {
      throw submissionError("Enter a valid contact email.");
    }
    return {
      kind: "contact",
      creator: field("Contact Name", 120, true),
      submitterEmail: contactEmail,
      title: topic,
      description: field("Message", 5000, true),
      attachments: []
    };
  }

  if (fields["Final Submission Confirmation"] !== "Accepted") {
    throw submissionError("Confirm the submission terms before sending.");
  }

  const category = field("Category", 40, true);
  const categories = ["Action", "Adventure", "Arcade", "Casual", "Multiplayer", "Puzzle", "Racing", "Simulation", "Sports", "Strategy", "Other"];
  if (!categories.includes(category)) throw submissionError("Choose a valid game category.");

  const submitterEmail = field("Submitter Email", 254, true);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(submitterEmail)) {
    throw submissionError("Enter a valid contact email.");
  }

  const httpsUrl = (name, required = false) => {
    const value = field(name, 2048, required);
    if (!value) return "";
    try {
      const url = new URL(value);
      if (!["http:", "https:"].includes(url.protocol)) throw new Error();
    } catch {
      throw submissionError("Enter a valid web address.");
    }
    return value;
  };

  const gameFile = attachments.find(file => /\.html$|\.zip$/i.test(file.filename));
  if (!gameFile) throw submissionError("Upload the required HTML or ZIP game file.");

  return {
    kind: "game",
    creator: field("Creator / Developer Name", 120, true),
    submitterEmail,
    title: field("Game Title", 160, true),
    category,
    playableUrl: httpsUrl("Playable Game URL"),
    description: field("Game Description", 5000, true),
    tags: field("Game Tags", 300),
    website: httpsUrl("Creator Website"),
    social: httpsUrl("Creator Social Link"),
    attachments
  };
}

exports.submitGame = onRequest({
  region,
  cors: [
    "https://nikunjprogames.github.io",
    "https://pleyz-dd9f8.web.app",
    "https://pleyz-dd9f8.firebaseapp.com"
  ],
  secrets: [
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPassword,
    smtpFrom,
    submissionRecipient,
    submissionRateLimitKey
  ],
  maxInstances: 2,
  timeoutSeconds: 60,
  memory: "512MiB"
}, async (request, response) => {
  if (request.method !== "POST") {
    response.set("Allow", "POST").status(405).json({ ok: false, error: "Use POST to submit this form." });
    return;
  }

  const ipAddress = request.ip || request.socket.remoteAddress;
  if (!ipAddress) {
    response.status(400).json({ ok: false, error: "The request could not be verified." });
    return;
  }

  try {
    const allowed = await allowSubmission(ipAddress, submissionRateLimitKey.value());
    if (!allowed) {
      response.status(429).json({ ok: false, error: "Too many submissions. Please try again later." });
      return;
    }

    const { fields, attachments } = await parseSubmission(request);
    const submission = readSubmissionFields(fields, attachments);
    if (submission.kind === "game") {
      const authorization = request.get("authorization") || "";
      const bearerToken = /^Bearer\s+([^\s]+)$/i.exec(authorization)?.[1];
      if (!bearerToken) {
        response.status(401).json({ ok: false, error: "Sign in to submit a game." });
        return;
      }
      try {
        await getAuth().verifyIdToken(bearerToken);
      } catch {
        response.status(401).json({ ok: false, error: "Your sign-in expired. Sign in again and resubmit." });
        return;
      }
    }
    const port = Number(smtpPort.value());
    const mailSettings = [
      smtpHost.value(),
      smtpUser.value(),
      smtpPassword.value(),
      smtpFrom.value(),
      submissionRecipient.value()
    ];
    if (!Number.isInteger(port) || port < 1 || port > 65535 || mailSettings.some(value => !value)) {
      console.error("Game submission mail secrets are not configured.");
      response.status(503).json({ ok: false, error: "The submission service is not configured yet." });
      return;
    }

    const transport = nodemailer.createTransport({
      host: smtpHost.value(),
      port,
      secure: port === 465,
      auth: { user: smtpUser.value(), pass: smtpPassword.value() }
    });
    const body = submission.kind === "contact"
      ? [
          `Name: ${submission.creator}`,
          `Contact email: ${submission.submitterEmail}`,
          `Topic: ${submission.title}`,
          "",
          "Message:",
          submission.description
        ].join("\n")
      : [
          `Creator / Developer: ${submission.creator}`,
          `Contact email: ${submission.submitterEmail}`,
          `Game title: ${submission.title}`,
          `Category: ${submission.category}`,
          `Playable URL: ${submission.playableUrl || "Not provided"}`,
          `Tags: ${submission.tags || "Not provided"}`,
          `Website: ${submission.website || "Not provided"}`,
          `Social link: ${submission.social || "Not provided"}`,
          "",
          "Game description:",
          submission.description
        ].join("\n");

    await transport.sendMail({
      from: {
        name: submission.kind === "contact" ? "PleyZ Contact" : "PleyZ Game Submissions",
        address: smtpFrom.value()
      },
      to: submissionRecipient.value(),
      replyTo: submission.submitterEmail,
      subject: `PleyZ ${submission.kind === "contact" ? "message" : "game submission"}: ${submission.title.replace(/[\r\n]+/g, " ").slice(0, 160)}`,
      text: body,
      attachments: submission.attachments.map(file => ({
        filename: file.filename,
        content: file.content,
        contentType: file.contentType,
        contentDisposition: "attachment"
      }))
    });

    response.status(200).json({ ok: true, kind: submission.kind });
  } catch (error) {
    if (error.statusCode === 400) {
      response.status(400).json({ ok: false, error: error.message });
      return;
    }
    console.error("Game submission email delivery failed:", error.code || "unknown");
    response.status(502).json({ ok: false, error: "We could not send your submission. Please try again later." });
  }
});
