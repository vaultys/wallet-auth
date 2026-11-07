<?php

declare(strict_types=1);

namespace Vaultys\WalletAuth;

use InvalidArgumentException;
use RuntimeException;

final class Verifier
{
    private readonly string $baseUrl;

    public function __construct(string $baseUrl, private readonly string $token)
    {
        $url = parse_url($baseUrl);
        $local = in_array($url['host'] ?? null, ['localhost', '127.0.0.1', '[::1]'], true);
        $scheme = $url['scheme'] ?? null;
        if (!isset($url['host']) || isset($url['user']) || isset($url['pass']) ||
            isset($url['query']) || isset($url['fragment']) ||
            ($scheme !== 'https' && !($local && $scheme === 'http'))) {
            throw new InvalidArgumentException('Use an HTTPS verifier URL or a local HTTP verifier.');
        }
        if (!preg_match('/^[A-Za-z0-9_-]{43,}$/D', $token)) {
            throw new InvalidArgumentException('Configure a random verifier token.');
        }
        $this->baseUrl = rtrim($baseUrl, '/');
    }

    public function metadata(): array
    {
        return $this->request('/v1/metadata');
    }

    public function start(string $browserSession, string $mode = 'https', ?string $enrolledWalletId = null): array
    {
        $body = ['browserSession' => $browserSession, 'mode' => $mode];
        if ($enrolledWalletId !== null) {
            $body['enrolledWalletId'] = $enrolledWalletId;
        }
        return $this->request('/v1/attempt', $body);
    }

    public function status(string $attemptId, string $browserSession): string
    {
        return $this->attempt($attemptId, $browserSession, 'status')['status'];
    }

    /** Returns the verified wallet once, with its canonical DID and base64 public identity. */
    public function consume(string $attemptId, string $browserSession): ?array
    {
        return $this->attempt($attemptId, $browserSession, 'consume')['wallet'];
    }

    public function cancel(string $attemptId, string $browserSession): void
    {
        $this->attempt($attemptId, $browserSession, 'cancel');
    }

    public function walletFrame(string $registration, string $frame): string
    {
        if (!preg_match('/^[a-f0-9]{64}$/D', $registration)) {
            throw new InvalidArgumentException('Invalid wallet channel.');
        }
        return $this->request('/v1/frame/' . $registration, ['frame' => $frame])['reply'];
    }

    private function attempt(string $id, string $browserSession, string $operation): array
    {
        if (!preg_match('/^[A-Za-z0-9_-]{32}$/D', $id)) {
            throw new InvalidArgumentException('Invalid attempt ID.');
        }
        return $this->request("/v1/attempt/$id/$operation", ['browserSession' => $browserSession]);
    }

    private function request(string $path, ?array $body = null): array
    {
        $handle = curl_init($this->baseUrl . $path);
        if ($handle === false) {
            throw new RuntimeException('Could not open a verifier connection.');
        }

        curl_setopt_array($handle, [
            CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $this->token, 'Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 3,
            CURLOPT_TIMEOUT => 10,
        ]);
        if ($body !== null) {
            curl_setopt($handle, CURLOPT_POSTFIELDS, json_encode($body, JSON_THROW_ON_ERROR));
        }

        $result = curl_exec($handle);
        $status = curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        if ($result === false || $status !== 200) {
            throw new RuntimeException("Wallet verifier request failed (HTTP $status).");
        }
        $decoded = json_decode($result, true, 512, JSON_THROW_ON_ERROR);
        if (!is_array($decoded)) {
            throw new RuntimeException('Invalid verifier response.');
        }
        return $decoded;
    }
}
