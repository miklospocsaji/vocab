## MODIFIED Requirements

### Requirement: DELETE /trajectories/{id} deletes a trajectory
`DELETE /trajectories/{id}` SHALL delete the caller's trajectory and answer 204 with no body. It SHALL also delete the books, words and lookups stored in that trajectory, and SHALL NOT change those of any other trajectory.

#### Scenario: Delete answers 204 and removes the trajectory
- **WHEN** a caller deletes one of their trajectories
- **THEN** the response is 204, and a later `GET /trajectories` no longer lists it

#### Scenario: Delete removes the trajectory's uploaded data
- **WHEN** `app/fixtures/vocab.db` was uploaded into two English trajectories and the caller deletes the first one
- **THEN** no book, word or lookup of the first trajectory remains stored, and the second trajectory still holds its 4 books, 640 words and 733 lookups
