<?php
declare(strict_types=1);

require_once __DIR__ . '/analytics-bootstrap.php';
require_once __DIR__ . '/admin-access.php';

header('Content-Type: application/json; charset=utf-8');

$expectedToken = 'ba7e42d060466c149e331452cc58339e64b62a3b61ed953e90f3ec274495f59d';
jg_website_admin_require($expectedToken, false);

analyticsJsonResponse([
    'live_state' => analyticsReadLiveState(),
]);
