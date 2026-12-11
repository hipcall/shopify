/**
 * Hipcall Live Chat for Shopify - widget loader & session isolation.
 *
 * Expects `window.hipcallWp` (rendered by blocks/hipcall-chat.liquid):
 * {
 *   widgetId: "uuid",
 *   scriptUrl: "https://use.hipcall.com[.tr]/widget/<uuid>",
 *   identifyUrl: "/apps/hipcall/identify",
 *   identity: { email, name, phone|null, sig } | null
 * }
 *
 * Order matters: the user_hash is fetched first, the widget's stored session
 * is cleared if the visitor changed, and only then is the Hipcall widget
 * script loaded, so it never starts with another visitor's session.
 */
(function (w, d) {
	'use strict';

	var config = w.hipcallWp;
	if (!config || !config.widgetId || !config.scriptUrl) {
		return;
	}

	var IDENTIFY_TIMEOUT_MS = 4000;
	var widgetId = String(config.widgetId);
	var sessionKey = 'hipcall_session_' + widgetId;
	var prechatKey = 'hipcall_prechat_submitted_' + widgetId;
	var identityKey = 'hipcall_shopify_identity_' + widgetId;

	// Reading window.localStorage / window.sessionStorage itself throws when the browser blocks storage
	// (e.g. Safari with all cookies blocked), so every access goes through this guard.
	function getStorage(name) {
		try {
			return w[name] || null;
		} catch (e) {
			return null;
		}
	}

	var local = getStorage('localStorage');
	var session = getStorage('sessionStorage');

	function getStoredItem(storage, key) {
		try {
			return storage ? storage.getItem(key) : null;
		} catch (e) {
			return null;
		}
	}

	function setStoredItem(storage, key, value) {
		try {
			if (storage) {
				storage.setItem(key, value);
			}
		} catch (e) {
			// Ignore storage quota or privacy mode errors.
		}
	}

	function removeStoredItem(storage, key) {
		try {
			if (storage) {
				storage.removeItem(key);
			}
		} catch (e) {
			// Ignore storage access errors.
		}
	}

	function removeCookie(name) {
		try {
			var expired = '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/; SameSite=Lax';
			d.cookie = encodeURIComponent(name) + expired;
			d.cookie = encodeURIComponent(name) + expired + '; domain=' + w.location.hostname;
		} catch (e) {
			// Ignore cookie access errors.
		}
	}

	// Remove every copy of the widget session (localStorage, sessionStorage and the fallback cookie)
	// so the widget starts a fresh session on its own. The widget's internal fields are never read or written.
	function clearWidgetSession() {
		removeStoredItem(local, sessionKey);
		removeStoredItem(session, sessionKey);
		removeStoredItem(local, prechatKey);
		removeStoredItem(session, prechatKey);
		removeCookie(sessionKey);
		removeCookie(prechatKey);
	}

	// Ask the app (through the Shopify app proxy) for the Hipcall user_hash.
	// done(user, failed): user is null for anonymous visitors; failed is true when
	// a logged-in customer could not be verified (network error, timeout, ...).
	function resolveUser(done) {
		var identity = config.identity;
		if (!identity || !identity.sig || !config.identifyUrl || typeof w.fetch !== 'function') {
			done(null, false);
			return;
		}

		var finished = false;
		function finish(user, failed) {
			if (!finished) {
				finished = true;
				done(user, failed);
			}
		}

		var timer = setTimeout(function () {
			finish(null, true);
		}, IDENTIFY_TIMEOUT_MS);

		w.fetch(config.identifyUrl, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify({ email: identity.email, sig: identity.sig })
		})
			.then(function (response) {
				if (!response.ok) {
					throw new Error('identify failed: ' + response.status);
				}
				return response.json();
			})
			.then(function (data) {
				clearTimeout(timer);
				if (!data || !data.user_hash) {
					throw new Error('identify failed: no user_hash');
				}
				finish(
					{
						email: identity.email,
						name: identity.name,
						phone: identity.phone || null,
						user_hash: String(data.user_hash)
					},
					false
				);
			})
			['catch'](function () {
				clearTimeout(timer);
				finish(null, true);
			});
	}

	function start(currentUser, identifyFailed) {
		var currentIdentity = currentUser ? currentUser.user_hash : '';

		// "Did the visitor change?" is answered only from our own key, which stores the last user_hash.
		var previousIdentity =
			getStoredItem(local, identityKey) || getStoredItem(session, identityKey) || '';

		if (currentIdentity) {
			// Logged-in verified customer: if a different verified customer was active before, wipe the old session.
			if (previousIdentity && previousIdentity !== currentIdentity) {
				clearWidgetSession();
			}
			setStoredItem(local, identityKey, currentIdentity);
			setStoredItem(session, identityKey, currentIdentity);
		} else if (previousIdentity && !identifyFailed) {
			// Visitor is logged out but a verified customer was active in this browser:
			// wipe the session so the previous customer's chat history is not exposed.
			// (Skipped when verification merely failed, so a network error doesn't log the customer out of the chat.)
			clearWidgetSession();
			removeStoredItem(local, identityKey);
			removeStoredItem(session, identityKey);
		}

		// Hipcall command queue, then the user, then the widget itself.
		w.HipcallWidget = 'hc';
		w.hc =
			w.hc ||
			function () {
				(w.hc.q = w.hc.q || []).push(arguments);
			};

		if (currentUser) {
			var userCommand = {
				email: currentUser.email,
				name: currentUser.name,
				user_hash: currentUser.user_hash
			};
			if (currentUser.phone) {
				userCommand.phone = currentUser.phone;
			}
			w.hc('user', userCommand);
		}

		var script = d.createElement('script');
		script.id = 'hc';
		script.async = true;
		script.src = config.scriptUrl;
		(d.head || d.body).appendChild(script);
	}

	resolveUser(start);
})(window, document);
