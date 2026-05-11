/**
 * Can You Play? — PS5 Client-Side Logic
 *
 * Runs in the PS5 WebKit browser as plain vanilla JS (no frameworks, no bundler).
 * CONSOLE_ID and API_BASE are defined in index.html before this script is loaded.
 */

/* ===== DOM References ===== */
const btnRequest        = document.getElementById('btn-request');
const statusLight       = document.getElementById('status-light');
const statusLabel       = document.getElementById('status-label');
const messageContainer  = document.getElementById('message-container');
const messageText       = document.getElementById('message-text');

/* ===== State Classes & Labels ===== */
const STATE_CLASSES = ['state-unknown', 'state-pending', 'state-affirmative', 'state-negative'];

const STATE_LABELS = {
  unknown:     'Unknown',
  pending:     'Waiting...',
  affirmative: 'Available',
  negative:    'Unavailable',
};

const EXPIRY_MS = 10 * 60 * 1000; // 10 minutes in milliseconds

/* ===== Status Light Renderer ===== */

/**
 * Renders the Status Light for the given state and respondedAt timestamp.
 * Applies the 10-minute expiry check: if state is affirmative or negative
 * and respondedAt is more than 10 minutes ago, renders as unknown instead.
 *
 * @param {string}      state       - "unknown" | "pending" | "affirmative" | "negative"
 * @param {string|null} respondedAt - ISO 8601 timestamp or null
 */
function renderStatusLight(state, respondedAt) {
  let effectiveState = state;

  // Apply expiry check (Requirement 6.7)
  if ((state === 'affirmative' || state === 'negative') && respondedAt) {
    const respondedAtMs = new Date(respondedAt).getTime();
    if (Date.now() - respondedAtMs > EXPIRY_MS) {
      effectiveState = 'unknown';
    }
  }

  // Remove all state classes, then apply the correct one
  STATE_CLASSES.forEach(function (cls) {
    statusLight.classList.remove(cls);
  });
  statusLight.classList.add('state-' + effectiveState);

  // Update label text and aria-label
  const label = STATE_LABELS[effectiveState] || 'Unknown';
  statusLabel.textContent = label;
  statusLight.setAttribute('aria-label', 'Status: ' + label);
}

/* ===== Message Display Helpers ===== */

const MESSAGE_CLASSES = ['message-confirmation', 'message-error', 'message-waiting'];

/**
 * Shows a message in the message container with the given type.
 *
 * @param {string} text - The message text to display
 * @param {string} type - "confirmation" | "error" | "waiting"
 */
function showMessage(text, type) {
  // Remove all message type classes first
  MESSAGE_CLASSES.forEach(function (cls) {
    messageContainer.classList.remove(cls);
  });

  messageText.textContent = text;
  messageContainer.classList.add('message-' + type);
  messageContainer.style.display = 'block';
}

/**
 * Hides the message container and removes all message type classes.
 */
function hideMessage() {
  messageContainer.style.display = 'none';
  MESSAGE_CLASSES.forEach(function (cls) {
    messageContainer.classList.remove(cls);
  });
  messageText.textContent = '';
}

/* ===== Status Polling ===== */

/**
 * Fetches the current session state from GET /api/status and updates the Status Light.
 * On network error, silently retains the last known state.
 */
function pollStatus() {
  fetch(API_BASE + '/api/status', {
    method: 'GET',
    headers: {
      'X-Console-ID': CONSOLE_ID,
    },
  })
    .then(function (response) {
      if (!response.ok) {
        // Non-2xx: silently retain last known state
        return null;
      }
      return response.json();
    })
    .then(function (data) {
      if (data) {
        renderStatusLight(data.state, data.respondedAt);
      }
    })
    .catch(function () {
      // Network error: silently retain last known state (Requirement 6.5 / design error handling)
    });
}

/* ===== Button Press Handler ===== */

/**
 * Handles the "Can You Play?" button press.
 * Disables the button, shows a waiting message, POSTs to /api/request,
 * then handles success, in-flight, error, and 403 cases.
 */
function handleButtonPress() {
  // Disable button immediately to prevent duplicate presses
  btnRequest.disabled = true;
  showMessage('Waiting...', 'waiting');

  fetch(API_BASE + '/api/request', {
    method: 'POST',
    headers: {
      'X-Console-ID': CONSOLE_ID,
      'Content-Type': 'application/json',
    },
  })
    .then(function (response) {
      // Handle 403 Unauthorized separately — do NOT re-enable button
      if (response.status === 403) {
        hideMessage();
        showMessage('This device is not authorized.', 'error');
        // Button remains disabled — device is not authorized
        return null;
      }

      return response.json().then(function (data) {
        return { httpStatus: response.status, data: data };
      });
    })
    .then(function (result) {
      if (result === null) {
        // 403 case already handled above
        return;
      }

      var data = result.data;

      if (data.status === 'sent') {
        // Success: show confirmation for ≥3 seconds, then re-enable (Requirement 3.3)
        hideMessage();
        showMessage('Message sent to Dae Mohammad.', 'confirmation');
        setTimeout(function () {
          hideMessage();
          btnRequest.disabled = false;
        }, 3000);

      } else if (data.status === 'in_flight') {
        // Already pending: re-enable immediately, update light via next poll (Requirement 3.5)
        hideMessage();
        btnRequest.disabled = false;

      } else {
        // Explicit error status from server (Requirement 3.4)
        hideMessage();
        showMessage('Could not reach Dae Mohammad. Please try again.', 'error');
        btnRequest.disabled = false;
      }
    })
    .catch(function () {
      // Network failure (Requirement 3.4)
      hideMessage();
      showMessage('Could not reach Dae Mohammad. Please try again.', 'error');
      btnRequest.disabled = false;
    });
}

/* ===== Initialisation ===== */

// Render Unknown state immediately on load (Requirement 6.4)
renderStatusLight('unknown', null);

// Fetch current status immediately on load (Requirement 6.5)
pollStatus();

// Start polling every 5 seconds (Requirement 6.5 — update within 10 s)
setInterval(pollStatus, 5000);

// Attach click handler to the request button
btnRequest.addEventListener('click', function () {
  if (!btnRequest.disabled) {
    handleButtonPress();
  }
});
