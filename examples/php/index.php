<?php

declare(strict_types=1);

use Vaultys\WalletAuth\Verifier;

require __DIR__ . '/../../vendor/autoload.php';

function jsonResponse(array $data, int $status = 200): never
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode($data, JSON_THROW_ON_ERROR);
    exit;
}

function redirectHome(): never
{
    header('Location: /', true, 303);
    exit;
}

function escape(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

header('Cache-Control: no-store');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');

try {
    $verifier = new Verifier(
        getenv('VAULTYS_VERIFIER_URL') ?: 'http://localhost:4180',
        getenv('VAULTYS_VERIFIER_TOKEN') ?: ''
    );
    $method = $_SERVER['REQUEST_METHOD'];
    $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    $frameRoute = preg_match('#^/api/auth/connect/([a-f0-9]{64})$#D', $path, $frame);
    if ($path === '/.well-known/vaultys.json' || $frameRoute) {
        header('Access-Control-Allow-Origin: *');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type');
        if ($method === 'OPTIONS') {
            http_response_code(204);
            exit;
        }
        if ($path === '/.well-known/vaultys.json' && $method === 'GET') {
            jsonResponse($verifier->metadata());
        }
        if ($frameRoute && $method === 'POST') {
            $body = file_get_contents('php://input', false, null, 0, 256001);
            if ($body === false || strlen($body) > 256000) {
                http_response_code(413);
                exit;
            }
            header('Content-Type: text/plain');
            echo $verifier->walletFrame($frame[1], $body);
            exit;
        }
        jsonResponse(['error' => 'Method not allowed'], 405);
    }

    $secure = str_starts_with(getenv('APP_ORIGIN') ?: 'http://localhost:8080', 'https://');
    ini_set('session.use_strict_mode', '1');
    session_name($secure ? '__Host-vaultys_php' : 'vaultys_php');
    session_set_cookie_params(['path' => '/', 'secure' => $secure, 'httponly' => true, 'samesite' => 'Strict']);
    session_start();

    $binding = $_SESSION['binding'] ??= bin2hex(random_bytes(32));
    $csrf = $_SESSION['csrf'] ??= bin2hex(random_bytes(32));
    $attempt = $_SESSION['attempt'] ?? null;

    if ($method === 'POST') {
        $posted = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? $_POST['csrf'] ?? null;
        if (!is_string($posted) || !hash_equals($csrf, $posted)) {
            jsonResponse(['error' => 'Invalid request'], 403);
        }
        if ($path === '/start') {
            $_SESSION['attempt'] = $verifier->start($binding);
            redirectHome();
        }
        if ($path === '/finish' && $attempt) {
            $wallet = $verifier->consume($attempt['id'], $binding);
            if (!$wallet) {
                jsonResponse(['error' => 'Sign-in attempt is unavailable'], 409);
            }
            // A real app uses the verified DID to look up an allowed local account.
            session_regenerate_id(true);
            $_SESSION = ['wallet' => $wallet['did']];
            jsonResponse(['signedIn' => true]);
        }
        if ($path === '/cancel') {
            if ($attempt) {
                $verifier->cancel($attempt['id'], $binding);
            }
            unset($_SESSION['attempt']);
            redirectHome();
        }
        if ($path === '/logout') {
            session_regenerate_id(true);
            $_SESSION = [];
            redirectHome();
        }
    }

    if ($method === 'GET' && $path === '/status') {
        jsonResponse(['status' => $attempt ? $verifier->status($attempt['id'], $binding) : 'expired']);
    }
    if ($method !== 'GET' || $path !== '/') {
        jsonResponse(['error' => 'Not found'], 404);
    }

    $wallet = $_SESSION['wallet'] ?? null;
} catch (Throwable $error) {
    error_log($error->getMessage());
    jsonResponse(['error' => 'Wallet verification service is unavailable'], 502);
}
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Sign in with VaultysID · PHP example</title>
    <style>
        body { margin: 3rem auto; padding: 0 1rem; max-width: 38rem; font: 1rem/1.5 system-ui, sans-serif; color: #17243a; background: #f3f6fa; }
        main { background: white; border: 1px solid #dce4ee; border-radius: 1rem; padding: 1.5rem; }
        h1 { line-height: 1.15; }
        img { display: block; max-width: 100%; height: auto; }
        button { padding: .5rem .8rem; font: inherit; cursor: pointer; }
        code { overflow-wrap: anywhere; }
    </style>
</head>
<body>
<main>
    <small>VaultysID · PHP example</small>
    <h1>Sign in with VaultysID</h1>
    <?php if ($wallet): ?>
        <p>Signed in as <code><?= escape($wallet) ?></code></p>
        <form method="post" action="/logout">
            <input type="hidden" name="csrf" value="<?= escape($csrf) ?>">
            <button type="submit">Sign out</button>
        </form>
    <?php elseif ($attempt): ?>
        <img src="<?= escape($attempt['qr']) ?>" width="320" height="320" alt="VaultysID sign-in QR code">
        <p><a href="<?= escape($attempt['url']) ?>">Open VaultysID</a></p>
        <p id="status" role="status" data-csrf="<?= escape($csrf) ?>">Scan the QR code and approve in your wallet.</p>
        <form method="post" action="/cancel">
            <input type="hidden" name="csrf" value="<?= escape($csrf) ?>">
            <button type="submit">Cancel</button>
        </form>
        <script>
            const status = document.querySelector("#status");
            async function check() {
                const result = await fetch("/status");
                if (!result.ok) throw new Error();
                const { status: phase } = await result.json();
                if (phase === "verified") {
                    const response = await fetch("/finish", { method: "POST", headers: { "X-CSRF-Token": status.dataset.csrf } });
                    if (!response.ok) throw new Error();
                    location.assign("/");
                } else if (phase === "refused" || phase === "expired") {
                    status.textContent = "Sign-in " + phase + ". Cancel to start again.";
                } else {
                    setTimeout(poll, 700);
                }
            }
            const poll = () => check().catch(() => { status.textContent = "Could not finish sign-in. Cancel to try again."; });
            poll();
        </script>
    <?php else: ?>
        <p>Approve the request in your wallet to start a PHP session.</p>
        <form method="post" action="/start">
            <input type="hidden" name="csrf" value="<?= escape($csrf) ?>">
            <button type="submit">Start wallet sign-in</button>
        </form>
    <?php endif; ?>
</main>
</body>
</html>
