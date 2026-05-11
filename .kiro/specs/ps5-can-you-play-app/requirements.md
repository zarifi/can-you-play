# Requirements Document

## Introduction

"Can You Play?" is a closed, private PS5 application that enables a nephew to send a play request notification to his uncle (Dae Mohammad) with a single button press. The uncle receives the notification via WhatsApp and replies with "Yes" or "No". The application then displays a green or red light on the PS5 screen to indicate the uncle's availability. The system is intentionally minimal in UI and restricted to a fixed set of authorized family members.

## Glossary

- **App**: The "Can You Play?" PS5 application installed on the nephew's console.
- **Nephew**: An authorized family member who uses the App on a PS5 to send a play request.
- **Uncle**: Dae Mohammad, the single authorized recipient of play requests, who responds via a notification channel.
- **Play_Request**: The notification message sent to the Uncle when the Nephew presses the request button.
- **Notification_Channel**: The delivery mechanism used to send the Play_Request to the Uncle (WhatsApp).
- **Response**: The Uncle's reply to a Play_Request, either "Yes" or "No".
- **Status_Light**: The on-screen visual indicator displayed in the App — green for "Yes", red for "No", grey while waiting or on launch.
- **Response_Expiry**: The 10-minute window after the Uncle's response is recorded, after which the App automatically reverts the Status_Light to the Unknown state.
- **Authorized_User**: A Nephew or the Uncle who is permitted to use the system.
- **Notification_Service**: The backend service responsible for dispatching Play_Requests and receiving Responses.

---

## Requirements

### Requirement 1: PS5 Setup

**User Story:** As a Nephew, I want to access the App on my PS5, so that I can use it from the console without any complex setup.

#### Acceptance Criteria

1. WHEN the Nephew opens the PS5's built-in web browser (accessible via the Media tab), navigates to the App's URL, and saves it as a bookmark, THE App SHALL be accessible from the PS5 Media tab as a saved link without requiring any additional steps.
2. WHEN the Nephew opens the bookmarked App URL in the PS5 browser, THE App SHALL load to its main screen within 10 seconds on a standard home broadband connection.
3. IF the App's hosting server is unreachable when the Nephew attempts to load it, THEN THE PS5 browser SHALL display a connection error and THE App SHALL NOT show a partial or broken UI.

---

### Requirement 2: Minimal User Interface

**User Story:** As a Nephew, I want the simplest possible UI, so that sending a play request requires minimal effort.

#### Acceptance Criteria

1. THE App SHALL display a single "Can You Play?" request button as the primary UI element, positioned at the horizontal and vertical center of the main screen and occupying at least 30% of the screen's shorter dimension.
2. THE App SHALL display the Status_Light on the main screen in one of four named states: Pending (grey, no response yet), Available (green, Uncle replied "Yes"), Unavailable (red, Uncle replied "No"), or Unknown (grey, app just launched with no prior session data).
3. THE App SHALL contain no more than three interactive or informational UI elements on the main screen at any time; a third element is permitted only when it is required to display an error message or a send-confirmation message as defined in Requirement 3.

---

### Requirement 3: Send Play Request

**User Story:** As a Nephew, I want to press a button to notify my uncle, so that I can ask if he is available to play.

#### Acceptance Criteria

1. WHEN the Nephew presses the request button and no Play_Request is currently in-flight, THE Notification_Service SHALL send a Play_Request to the Uncle via the configured Notification_Channel.
2. THE Play_Request message SHALL contain the text "Dae Mohammad can you play?".
3. WHEN the Notification_Service accepts the Play_Request (i.e., returns a success acknowledgement), THE App SHALL display a non-interactive confirmation message visible for at least 3 seconds indicating the message was sent, and the request button SHALL become non-pressable until the confirmation period ends.
4. IF the Notification_Service call fails (i.e., returns an error or times out after all retries are exhausted), THEN THE App SHALL display the exact error message "Could not reach Dae Mohammad. Please try again." and the request button SHALL return to a pressable state so the Nephew can retry.
5. WHILE a Play_Request is in-flight (sent but not yet acknowledged by the Notification_Service), THE App SHALL disable the request button to prevent duplicate requests and SHALL display a non-interactive "Waiting..." message to indicate that delivery is in progress.
6. WHILE the Notification_Service is retrying delivery of a Play_Request, THE App SHALL continue displaying the "Waiting..." message and the request button SHALL remain disabled until either a dispatch confirmation is received or all retries are exhausted.

---

### Requirement 4: Uncle Receives Notification

**User Story:** As the Uncle, I want to receive a notification on my preferred channel, so that I am informed when a Nephew wants to play.

#### Acceptance Criteria

1. THE Notification_Service SHALL use WhatsApp (via the Twilio WhatsApp Sandbox) as the sole Notification_Channel for delivering Play_Requests to the Uncle's personal WhatsApp number.
2. WHEN a Play_Request is sent, THE Notification_Service SHALL obtain a dispatch confirmation from the Twilio API within 60 seconds of receiving the Play_Request.
3. IF the Notification_Service does not obtain a dispatch confirmation within 60 seconds, THEN THE Notification_Service SHALL retry delivery up to 3 times with a 20-second interval between attempts; IF all delivery attempts fail, THE Notification_Service SHALL notify the Nephew via the App that the notification could not be delivered.
4. THE Notification_Service SHALL allow the Uncle's WhatsApp number and Twilio API credentials to be configured by an administrator via a configuration file or environment variable, without modifying application code.

---

### Requirement 5: Uncle Responds to Play Request

**User Story:** As the Uncle, I want to reply "Yes" or "No" to a play request, so that my nephew knows whether I am available.

#### Acceptance Criteria

1. WHEN the Uncle replies with the text "Yes" (case-insensitive) to a Play_Request, THE Notification_Service SHALL record the Response as affirmative.
2. WHEN the Uncle replies with the text "No" (case-insensitive) to a Play_Request, THE Notification_Service SHALL record the Response as negative.
3. IF the Uncle's reply does not match "Yes" or "No" (case-insensitive), THEN THE Notification_Service SHALL discard the message and the Response state SHALL remain unchanged.
4. IF the Uncle sends a reply and no Play_Request is currently awaiting a Response, THEN THE Notification_Service SHALL discard the reply and the Response state SHALL remain unchanged.
5. IF the Uncle sends a reply and a Response has already been recorded for the current Play_Request, THEN THE Notification_Service SHALL discard the duplicate reply and the previously recorded Response state SHALL remain unchanged.

---

### Requirement 6: Display Response Status Light

**User Story:** As a Nephew, I want to see a colored light on the app, so that I immediately know whether my uncle is available to play.

#### Acceptance Criteria

1. WHEN the Notification_Service records an affirmative Response, THE App SHALL display the Status_Light in the Available (green) state.
2. WHEN the Notification_Service records a negative Response, THE App SHALL display the Status_Light in the Unavailable (red) state.
3. WHILE no Response has been received for the current session, THE App SHALL display the Status_Light in the Pending (grey) state.
4. WHEN the App is launched with no prior session data, THE App SHALL display the Status_Light in the Unknown (grey) state.
5. WHEN a new Response is received, THE App SHALL update the Status_Light within 10 seconds of the Notification_Service recording the Response.
6. THE Notification_Service SHALL include a response type field (value: "affirmative" or "negative") in the payload delivered to the App, so that THE App can determine the correct Status_Light state without parsing the raw reply text.
7. WHEN the App reads a session state of "affirmative" or "negative" from the Notification_Service and the response was recorded more than 10 minutes ago (based on the `respondedAt` timestamp), THE App SHALL display the Status_Light in the Unknown (grey) state instead of the recorded response state, without modifying the server-side session state.

---

### Requirement 7: Closed and Private System

**User Story:** As a family member, I want the system to be restricted to authorized users only, so that no one outside the family can send or receive messages.

#### Acceptance Criteria

1. THE App SHALL only permit Authorized_Users to send Play_Requests.
2. THE Notification_Service SHALL only deliver Play_Requests to the Uncle's pre-configured contact details.
3. IF an unauthenticated or unauthorized request is made to the Notification_Service, THEN THE Notification_Service SHALL return an error response to the caller indicating the request was denied.
4. THE App SHALL authenticate each Nephew's PS5 console against a pre-configured list of authorized console identifiers before allowing a Play_Request to be sent; IF authentication fails, THEN THE App SHALL block the Play_Request and display a message to the Nephew indicating their device is not authorized.
5. WHEN an Authorized_User's session is revoked or suspended by an administrator, THE Notification_Service SHALL reject Play_Requests from that user and THE App SHALL display a message to the Nephew indicating their session is inactive.

---

### Requirement 8: VoIP Communication (Future Enhancement)

**User Story:** As a family member, I want to optionally enable voice calls between the Nephew and the Uncle, so that we can communicate in real time after confirming availability.

#### Acceptance Criteria

1. WHERE the VoIP feature is enabled, WHEN the Uncle responds with "Yes" to the availability request, THE App SHALL display a voice call option on the main screen.
2. IF the VoIP feature is enabled and the App fails to display the voice call option due to a UI or state management error, THEN THE App SHALL attempt to re-display the voice call option once within 3 seconds, and display an error message to the Nephew if the retry does not succeed.
3. WHERE the VoIP feature is enabled, WHEN the Nephew initiates a voice call, THE App SHALL place an outgoing call to the Uncle's configured VoIP endpoint, causing the Uncle's device to ring.
4. WHERE the VoIP feature is enabled, WHEN an incoming voice call is placed, THE Notification_Service SHALL send a notification to the Uncle's device presenting the option to accept or decline the call.
5. WHERE the VoIP feature is enabled, IF the voice call fails to establish a connection within 30 seconds of initiation, THEN THE App SHALL terminate the call attempt and display an error message to the Nephew indicating the call could not be connected.
