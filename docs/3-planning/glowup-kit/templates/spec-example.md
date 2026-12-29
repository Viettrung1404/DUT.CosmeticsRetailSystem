## ADDED Requirements

### Requirement: GU-STOCK-01 Resolve stock after clarification
The server SHALL bind each stock lookup to a visible product, a validated variant and a city in the current conversation.

#### Scenario: Two variants are eligible
- **WHEN** B is visible with 15 ml and 30 ml and the customer asks for stock in Đà Nẵng without a size
- **THEN** the assistant requests the size without claiming a stock status or invoking stock lookup

#### Scenario: The size completes a pending request
- **WHEN** the same conversation is awaiting B's size in Đà Nẵng and the customer says “30 ml nhé”
- **THEN** the server resolves B's current 30 ml variant and calls availability once for Đà Nẵng

#### Scenario: No active context
- **WHEN** a new conversation begins with “30 ml nhé”
- **THEN** the assistant requests product context and does not query inventory

#### Scenario: Stock lookup fails
- **WHEN** availability times out
- **THEN** the server reports an unknown stock status and offers a retry without asserting that stock is zero
