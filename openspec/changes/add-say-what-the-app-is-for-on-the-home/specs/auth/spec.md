## ADDED Requirements

### Requirement: The home page says what the app is for
The home page SHALL show a paragraph with exactly the text `Practise the words you looked up on your Kindle.` directly under the "Kindle Vocab" heading, whatever the sign-in state and whatever the API state, including while the API state is still "checking".

#### Scenario: Tagline is shown under the heading when signed out
- **WHEN** the web app loads with no session
- **THEN** the element directly after the "Kindle Vocab" heading is a paragraph whose text is exactly `Practise the words you looked up on your Kindle.`

#### Scenario: Tagline is shown when signed in
- **WHEN** the web app loads with a valid session and `GET /me` returns an email address
- **THEN** the paragraph `Practise the words you looked up on your Kindle.` is shown directly under the "Kindle Vocab" heading, alongside the email address and the "Sign out" button

#### Scenario: Tagline is shown while the API state is checking
- **WHEN** the web app has loaded and `GET /health` has not answered yet, so the API state shows "checking"
- **THEN** the paragraph `Practise the words you looked up on your Kindle.` is shown directly under the "Kindle Vocab" heading

## MODIFIED Requirements

### Requirement: Signed-out visitors see only the sign-in screen
A visitor who is not signed in SHALL see the app's name, the line saying what the app is for, the API's health and a "Sign in" button, and nothing else. Pressing "Sign in" SHALL start the managed login redirect.

#### Scenario: Signed-out visitor sees name, health and sign-in button
- **WHEN** the web app loads with no session
- **THEN** it shows the app's name, the line `Practise the words you looked up on your Kindle.`, the API's health and a "Sign in" button, and no email address or "Sign out" button

#### Scenario: Sign in starts the managed login redirect
- **WHEN** a signed-out visitor presses "Sign in"
- **THEN** the OIDC client starts a sign-in redirect
