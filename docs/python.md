# Sign in with VaultysID in Python

The `vaultys-wallet-auth` package is a Python 3.11+ client for the standalone verifier. The client uses the Python standard library. FastAPI, Django, and Flask can share it and keep their existing account and session code.

## Run the FastAPI example

From the repository root, install the client and example dependencies and build the shared browser UI.

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install ./packages/python -r examples/fastapi/requirements.txt
pnpm install --frozen-lockfile
pnpm --filter 'wallet-auth-direct...' build
```

Start the [private verifier](verifier-api.md#run-the-verifier) with `APP_ORIGIN=http://localhost:8081`. Use the same `APP_ORIGIN` and `VAULTYS_VERIFIER_TOKEN` in the terminal running FastAPI.

```sh
. .venv/bin/activate
python -m uvicorn app:app --app-dir examples/fastapi --port 8081
```

Open [localhost:8081](http://localhost:8081). For a separate phone on a localhost setup, use **PeerJS QR**. For HTTPS QR or a server-routed code, expose the app at an HTTPS address reachable by the wallet and set `APP_ORIGIN` to that address in both processes.

The example uses the same interface as the Node demo and keeps demo accounts and sessions in memory. Its HTTPS QR and 8-digit code flows were tested with a test wallet.

## Integrate into an existing app

Install the package from a checkout with `python -m pip install /path/to/wallet-auth/packages/python`. The package is currently unpublished.

```python
from vaultys_wallet_auth import Verifier

verifier = Verifier(verifier_url, verifier_token)
attempt = verifier.start(browser_binding)

# In a CSRF-protected endpoint after the wallet approves.
wallet = verifier.consume(attempt_id, browser_binding)
if wallet is not None:
    user = find_linked_user(wallet["did"])
```

Read `browser_binding` from the server-controlled browser session used when starting the attempt. `find_linked_user` is your application's lookup. Check the app's account policy before creating a session. Forward signed metadata and wallet frames as described in the [verifier API](verifier-api.md#app-flow).

The client uses synchronous HTTP. Use a synchronous endpoint or a thread pool when calling it from an async framework.

- **Django.** In a CSRF-protected view, consume the result, load the linked active user, and call `django.contrib.auth.login(request, user)`. If the app configures multiple backends, pass its chosen backend explicitly. [Django authentication](https://docs.djangoproject.com/en/5.0/topics/auth/default/#how-to-log-a-user-in)
- **Flask.** In a CSRF-protected route, consume the result, load the linked user, and call `flask_login.login_user(user)`. Store the verifier binding on the server. [Flask-Login](https://flask-login.readthedocs.io/en/latest/)

These are framework recipes. The runnable starter is FastAPI.
