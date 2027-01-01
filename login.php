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
    $username = sanitize($_POST['username'] ?? '');
    $password = $_POST['password'] ?? '';
    $result = Auth::login($username, $password, $conn);
    if ($result['success']) {
        redirect('chat');
    } else {
        $error = $result['message'];
    }
}

$cspNonceAttr = htmlspecialchars($cspNonce ?? '', ENT_QUOTES, 'UTF-8');
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
    <title>Sign in — Liquid Chat</title>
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
                <a href="register" class="lc-btn lc-btn-primary lc-btn-sm">Create account</a>
            </div>
        </header>

        <main class="lc-auth">
            <section class="lc-auth-stage lc-auth-mini" aria-hidden="true">
                <div class="lc-window">
                    <div class="lc-thread">
                        <div class="lc-thread-head">
                            <div class="lc-peer lc-peer-5">LC</div>
                            <div>
                                <div class="lc-thread-name">Liquid Core</div>
                                <div class="lc-thread-status">waiting for you</div>
                            </div>
                        </div>
                        <div class="lc-thread-body">
                            <div class="lc-bubble lc-bubble-in">Welcome back. Your folders and drafts are still here.<time>09:12</time></div>
                            <div class="lc-bubble lc-bubble-out">Signing in now.<time>09:12 ✓✓</time></div>
                            <div class="lc-bubble lc-bubble-in">Stories from last night are still up.<span class="lc-react">❤️ 1</span><time>09:13</time></div>
                            <div class="lc-bubble lc-bubble-out">Open the Saved folder after this.<time>09:13 ✓✓</time></div>
                            <div class="lc-bubble lc-bubble-in">Saved music is still in your profile.<time>09:14</time></div>
                        </div>
                        <div class="lc-composer"><span>Message</span><span class="lc-send">➤</span></div>
                    </div>
                </div>
            </section>

            <section class="lc-auth-panel">
                <div class="lc-auth-head">
                    <div class="lc-brand-mark"><img src="assets/logo.svg" alt="Liquid Chat"></div>
                    <h1>Sign in</h1>
                    <p>Use your username or email to open Web A.</p>
                </div>

                <?php if ($error): ?>
                    <div class="lc-alert lc-alert-error" role="alert"><?php echo htmlspecialchars($error, ENT_QUOTES, 'UTF-8'); ?></div>
                <?php endif; ?>
                <?php if ($success): ?>
                    <div class="lc-alert lc-alert-success" role="status"><?php echo htmlspecialchars($success, ENT_QUOTES, 'UTF-8'); ?></div>
                <?php endif; ?>

                <form method="POST" action="">
                    <div class="lc-field">
                        <label for="username" class="lc-label">Username or email</label>
                        <input type="text" id="username" name="username" class="lc-input" placeholder="username or email" required autocomplete="username" autofocus>
                    </div>

                    <div class="lc-field">
                        <label for="password" class="lc-label">Password</label>
                        <div class="lc-input-wrap">
                            <input type="password" id="password" name="password" class="lc-input lc-input-pass" placeholder="Your password" required autocomplete="current-password">
                            <button type="button" class="lc-pass-btn" data-toggle-pass="password" aria-label="Show password" aria-pressed="false">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                            </button>
                        </div>
                    </div>

                    <div class="lc-row-between">
                        <label class="lc-check">
                            <input type="checkbox" name="remember">
                            <span>Keep me signed in</span>
                        </label>
                        <a href="forgot-password" class="lc-link">Forgot password?</a>
                    </div>

                    <button type="submit" class="lc-btn lc-btn-primary lc-btn-full">Sign in</button>
                </form>

                <div class="lc-auth-foot">
                    New here? <a href="register" class="lc-link">Create an account</a>
                </div>
            </section>
        </main>
    </div>
    <script src="js/public.js?v=<?php echo file_exists(__DIR__ . '/js/public.js') ? filemtime(__DIR__ . '/js/public.js') : 1; ?>"></script>
</body>
</html>
