<?php
if (!file_exists(__DIR__ . '/includes/config.php') || (!file_exists(__DIR__ . '/installed.lock') && !file_exists(__DIR__ . '/storage/installed.lock'))) {
    if (file_exists(__DIR__ . '/install.php')) {
        header('Location: install.php');
        exit;
    }
}
require_once __DIR__ . '/includes/config.php';
require_once __DIR__ . '/includes/functions.php';
require_once __DIR__ . '/includes/auth.php';

if (Auth::isLoggedIn()) {
    redirect('chat');
}

$error = '';
$success = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $fullName = sanitize($_POST['full_name'] ?? '');
    $username = sanitize($_POST['username'] ?? '');
    $email = sanitize($_POST['email'] ?? '');
    $password = $_POST['password'] ?? '';
    $confirmPassword = $_POST['confirm_password'] ?? '';

    if ($password !== $confirmPassword) {
        $error = 'Passwords do not match';
    } else {
        $result = Auth::register($email, $username, $password, $fullName, $conn);
        if ($result['success']) {
            $success = 'Account created successfully! Redirecting to sign in…';
            header('refresh:2;url=login');
        } else {
            $error = $result['message'];
        }
    }
}

$cspNonceAttr = htmlspecialchars($cspNonce ?? '', ENT_QUOTES, 'UTF-8');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Create account — Liquid Chat</title>
    <meta name="theme-color" content="#6ea9d4">
    <script nonce="<?php echo $cspNonceAttr; ?>">
      (function () {
        try {
          var saved = localStorage.getItem('lc_public_mode');
          var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
          document.documentElement.setAttribute('data-lc-mode', dark ? 'dark' : 'light');
        } catch (e) {}
      })();
    </script>
    <link rel="stylesheet" href="css/public.css?v=<?php echo file_exists(__DIR__ . '/css/public.css') ? filemtime(__DIR__ . '/css/public.css') : 1; ?>">
    <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">
    <link rel="alternate icon" href="favicon.ico">
    <?php include 'includes/pwa_head.php'; ?>
</head>
<body>
    <div class="lc-shell">
        <header class="lc-nav">
            <a class="lc-brand" href="./">
                <span class="lc-brand-mark"><img src="assets/logo.svg" alt=""></span>
                <span>Liquid Chat</span>
            </a>
            <div class="lc-nav-actions">
                <button type="button" class="lc-icon-btn" data-theme-toggle aria-label="Toggle color mode" aria-pressed="false">
                    <span aria-hidden="true">◐</span>
                    <span data-theme-label>Theme</span>
                </button>
                <a href="login" class="lc-btn lc-btn-ghost lc-btn-sm">Sign in</a>
            </div>
        </header>

        <main class="lc-auth">
            <section class="lc-auth-stage lc-auth-mini" aria-hidden="true">
                <div class="lc-window">
                    <div class="lc-thread">
                        <div class="lc-thread-head">
                            <div class="lc-peer lc-peer-3">NA</div>
                            <div>
                                <div class="lc-thread-name">Nika A.</div>
                                <div class="lc-thread-status">online</div>
                            </div>
                        </div>
                        <div class="lc-thread-body">
                            <div class="lc-bubble lc-bubble-in">Pick a username — no phone number needed.<time>18:02</time></div>
                            <div class="lc-bubble lc-bubble-out">Done. Wallpaper is already set.<time>18:03 ✓✓</time></div>
                            <div class="lc-bubble lc-bubble-in">See you in chats.<span class="lc-react">🎉 1</span><time>18:03</time></div>
                            <div class="lc-bubble lc-bubble-out">Folders are ready when you are.<time>18:04 ✓✓</time></div>
                            <div class="lc-bubble lc-bubble-in">I’ll send the first voice note.<time>18:04</time></div>
                        </div>
                        <div class="lc-composer"><span>Message</span><span class="lc-send">➤</span></div>
                    </div>
                </div>
            </section>

            <section class="lc-auth-panel">
                <div class="lc-auth-head">
                    <div class="lc-brand-mark"><img src="assets/logo.svg" alt="Liquid Chat"></div>
                    <h1>Create account</h1>
                    <p>Choose a username and start chatting in Web A.</p>
                </div>

                <?php if ($error): ?>
                    <div class="lc-alert lc-alert-error" role="alert"><?php echo htmlspecialchars($error, ENT_QUOTES, 'UTF-8'); ?></div>
                <?php endif; ?>
                <?php if ($success): ?>
                    <div class="lc-alert lc-alert-success" role="status"><?php echo htmlspecialchars($success, ENT_QUOTES, 'UTF-8'); ?></div>
                <?php endif; ?>

                <form method="POST" action="" id="register-form">
                    <div class="lc-form-grid">
                        <div class="lc-field">
                            <label for="full_name" class="lc-label">Full name</label>
                            <input type="text" id="full_name" name="full_name" class="lc-input" placeholder="Your name" required autocomplete="name" autofocus>
                        </div>
                        <div class="lc-field">
                            <label for="username" class="lc-label">Username</label>
                            <input type="text" id="username" name="username" class="lc-input" placeholder="yourname" required autocomplete="username">
                        </div>
                    </div>

                    <div class="lc-field">
                        <label for="email" class="lc-label">Email</label>
                        <input type="email" id="email" name="email" class="lc-input" placeholder="you@example.com" required autocomplete="email">
                    </div>

                    <div class="lc-form-grid">
                        <div class="lc-field">
                            <label for="password" class="lc-label">Password</label>
                            <div class="lc-input-wrap">
                                <input type="password" id="password" name="password" class="lc-input lc-input-pass" placeholder="At least 8 characters" pattern=".{8,}" title="At least 8 characters" required autocomplete="new-password">
                                <button type="button" class="lc-pass-btn" data-toggle-pass="password" aria-label="Show password" aria-pressed="false">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                </button>
                            </div>
                        </div>
                        <div class="lc-field">
                            <label for="confirm_password" class="lc-label">Confirm password</label>
                            <div class="lc-input-wrap">
                                <input type="password" id="confirm_password" name="confirm_password" class="lc-input lc-input-pass" placeholder="Repeat password" required autocomplete="new-password">
                                <button type="button" class="lc-pass-btn" data-toggle-pass="confirm_password" aria-label="Show password" aria-pressed="false">
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                                </button>
                            </div>
                        </div>
                    </div>

                    <div class="lc-row-between">
                        <label class="lc-check">
                            <input type="checkbox" name="terms" required>
                            <span>I agree to the account rules for this server</span>
                        </label>
                    </div>

                    <button type="submit" class="lc-btn lc-btn-primary lc-btn-full">Create account</button>
                </form>

                <div class="lc-auth-foot">
                    Already have an account? <a href="login" class="lc-link">Sign in</a>
                </div>
            </section>
        </main>
    </div>
    <script src="js/public.js?v=<?php echo file_exists(__DIR__ . '/js/public.js') ? filemtime(__DIR__ . '/js/public.js') : 1; ?>"></script>
</body>
</html>
