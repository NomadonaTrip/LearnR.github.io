<?php
/**
 * LearnR Security — health check form handler.
 *
 * The browser posts here; nothing reaches Google Forms unless it passes:
 *   1. POST only, from our own origin
 *   2. Honeypot field empty (bots that fill it get a fake success)
 *   3. Not submitted faster than a human could fill the form
 *   4. Cloudflare Turnstile token verified with Cloudflare (hostname pinned)
 *   5. Per-IP rate limit
 *   6. Field validation (lengths, email format, allowed topics, link-stuffing)
 *
 * The Google Form URL, its entry IDs and the Turnstile secret live OUTSIDE
 * the web root and outside git, in:
 *   <folder above public_html>/learnr-private/contact-config.php
 * so the form ID never appears in page source, in this repo, or on the web.
 */

declare(strict_types=1);

const ALLOWED_ORIGINS   = ['https://learnr.ca', 'https://www.learnr.ca'];
const ALLOWED_HOSTNAMES = ['learnr.ca', 'www.learnr.ca']; // hostnames Turnstile reports
const CONTACT_EMAIL     = 'hello@learnr.ca';
const PRIVATE_DIR       = 'learnr-private';
const MIN_FILL_SECONDS  = 3;
const RATE_LIMIT_MAX    = 10;   // submissions per IP...
const RATE_LIMIT_WINDOW = 3600; // ...per this many seconds
const MAX_LINKS         = 3;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
header('X-Robots-Tag: noindex');

function respond(int $status, bool $ok, string $message = ''): void
{
    http_response_code($status);
    echo json_encode(['ok' => $ok, 'message' => $message]);
    exit;
}

function field(string $key): string
{
    $value = $_POST[$key] ?? '';
    return is_string($value) ? trim(str_replace("\0", '', $value)) : '';
}

$fallback = 'Something went wrong. Please email ' . CONTACT_EMAIL . ' and we will get back to you.';

// ── 1. Method & origin ────────────────────────────────────────
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    header('Allow: POST');
    respond(405, false, 'Method not allowed.');
}

$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
if ($origin !== '' && !in_array($origin, ALLOWED_ORIGINS, true)) {
    respond(403, false, 'Forbidden.');
}

// ── Config (outside web root) ─────────────────────────────────
$privateDir = dirname(__DIR__) . '/' . PRIVATE_DIR;
$configPath = $privateDir . '/contact-config.php';
if (!is_readable($configPath)) {
    error_log('contact.php: config not found at ' . $configPath);
    respond(500, false, $fallback);
}
$config = require $configPath;
foreach (['turnstile_secret', 'google_form_url', 'fields', 'topics', 'marketing_value'] as $key) {
    if (empty($config[$key])) {
        error_log("contact.php: config missing '$key'");
        respond(500, false, $fallback);
    }
}

// ── 2. Honeypot: pretend success so bots don't adapt ──────────
if (field('website') !== '') {
    respond(200, true);
}

// ── 3. Too fast to be human ───────────────────────────────────
$startedMs = (int) field('ts');
if ($startedMs <= 0 || (microtime(true) * 1000 - $startedMs) < MIN_FILL_SECONDS * 1000) {
    respond(200, true);
}

// ── 4. Cloudflare Turnstile ───────────────────────────────────
$token = field('cf-turnstile-response');
if ($token === '' || strlen($token) > 2048) {
    respond(400, false, 'Please complete the verification check and try again.');
}

$verify = curl_init('https://challenges.cloudflare.com/turnstile/v0/siteverify');
curl_setopt_array($verify, [
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => http_build_query([
        'secret'   => $config['turnstile_secret'],
        'response' => $token,
        'remoteip' => $_SERVER['REMOTE_ADDR'] ?? '',
    ]),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 10,
]);
$verifyBody = curl_exec($verify);
curl_close($verify);

$result = is_string($verifyBody) ? json_decode($verifyBody, true) : null;
if (!is_array($result)) {
    error_log('contact.php: Turnstile verification request failed');
    respond(502, false, $fallback);
}
if (empty($result['success'])
    || !in_array($result['hostname'] ?? '', ALLOWED_HOSTNAMES, true)
    || ($result['action'] ?? 'contact') !== 'contact') {
    respond(400, false, 'Verification failed. Please refresh the page and try again.');
}

// ── 5. Rate limit per IP ──────────────────────────────────────
$rateDir = $privateDir . '/ratelimit';
if (!is_dir($rateDir)) {
    @mkdir($rateDir, 0700, true);
}
$ip       = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
$rateFile = $rateDir . '/' . hash('sha256', $ip) . '.json';
$now      = time();
$handle   = @fopen($rateFile, 'c+');
if ($handle !== false) {
    flock($handle, LOCK_EX);
    $hits = json_decode((string) stream_get_contents($handle), true);
    $hits = array_values(array_filter(
        is_array($hits) ? $hits : [],
        fn($t) => is_int($t) && $t > $now - RATE_LIMIT_WINDOW
    ));
    if (count($hits) >= RATE_LIMIT_MAX) {
        flock($handle, LOCK_UN);
        fclose($handle);
        respond(429, false, 'Too many messages. Please try again later or email ' . CONTACT_EMAIL . '.');
    }
    $hits[] = $now;
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, json_encode($hits));
    flock($handle, LOCK_UN);
    fclose($handle);
}

// ── 6. Validate fields ────────────────────────────────────────
$name      = field('name');
$company   = field('company');
$email     = field('email');
$phone     = field('phone');
$topic     = field('topic');
$message   = field('message');
$marketing = field('marketing') === 'yes';

if ($name === '' || mb_strlen($name) > 100) {
    respond(422, false, 'Please enter your name.');
}
if ($company === '' || mb_strlen($company) > 150) {
    respond(422, false, 'Please enter your company name.');
}
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 254) {
    respond(422, false, 'Please enter a valid email address.');
}
if (mb_strlen($phone) > 40 || ($phone !== '' && !preg_match('/^[0-9+().\-\s x]{7,40}$/i', $phone))) {
    respond(422, false, 'Please check your phone number.');
}
if (!isset($config['topics'][$topic])) {
    respond(422, false, 'Please choose what we can help with.');
}
if (mb_strlen($message) > 3000) {
    respond(422, false, 'Please keep your message under 3000 characters.');
}
if (preg_match_all('~https?://|www\.~i', $name . ' ' . $company . ' ' . $message) > MAX_LINKS) {
    respond(422, false, 'Please remove some links from your message.');
}

// ── Forward to Google Forms ───────────────────────────────────
$f = $config['fields'];
$payload = [
    $f['name']    => $name,
    $f['company'] => $company,
    $f['email']   => $email,
    $f['phone']   => $phone,
    $f['topic']   => $config['topics'][$topic], // exact Google option text
    $f['message'] => $message,
];
if ($marketing) {
    $payload[$f['marketing']] = $config['marketing_value'];
}

$forward = curl_init($config['google_form_url']);
curl_setopt_array($forward, [
    CURLOPT_POST           => true,
    CURLOPT_POSTFIELDS     => http_build_query($payload),
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT        => 15,
]);
curl_exec($forward);
$status = (int) curl_getinfo($forward, CURLINFO_RESPONSE_CODE);
curl_close($forward);

if ($status !== 200) {
    error_log("contact.php: Google Forms returned HTTP $status");
    respond(502, false, $fallback);
}

respond(200, true);
