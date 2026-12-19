**Map** — declare the trusted goals and the checks required before a draft exists.

# Selecting a verification plan

Run `planAnswerVerification` before asking for a draft. The app owns the goal identifiers, exact question shortcuts, comparisons, permissions and source revision. Declare mandatory comparisons on the base setup. A goal can add several checks to the same field. The builder rejects ambiguous routes and pins the selected checks on resume.

A parser or LLM may propose a list using `model-proposed`. Ask the person to confirm all requested facts, including omissions. Use the confirmed list to start a new turn. Never spread a client object into an authoritative request. A text shortcut is trusted only for that exact question in the authorized task. For anything else, clarify. Use the existing argument-source rules for missing tool inputs.

The closed plan checks the submitted fields. It cannot prove a host chose the right goals. Independently declare requested facts when the answer protocol uses claims. Rebuild with a fresh revision after changing any input, grant, interpretation or source.
