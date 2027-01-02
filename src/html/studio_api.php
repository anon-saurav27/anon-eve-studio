<?php
# vim: syntax=php tabstop=4 softtabstop=0 noexpandtab laststatus=1 ruler

/**
 * html/studio_api.php
 *
 * Standalone REST endpoint for anon-eve-studio so stock /opt/unetlab/html/api.php
 * remains 100% unmodified (required by EVE-NG Community 6.2.x qemu_wrapper).
 *
 * Supported endpoints:
 *   GET  /studio_api.php?action=ipplan&lab=/path/to/lab.unl
 *   PUT  /studio_api.php?action=ipplan&lab=/path/to/lab.unl
 *   GET  /studio_api.php?action=publish-data&lab=/path/to/lab.unl
 *   POST /studio_api.php?action=publish-bundle&lab=/path/to/lab.unl
 */

require_once('/opt/unetlab/html/includes/init.php');
require_once(BASE_DIR.'/html/includes/api_authentication.php');
require_once(BASE_DIR.'/html/includes/api_topology.php');
require_once(BASE_DIR.'/html/includes/api_studio.php');

header('Content-Type: application/json');
header('X-Powered-By: anon-eve-studio API');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Cache-Control: post-check=0, pre-check=0');
header('Pragma: no-cache');

function eveStudioSendJson($output) {
	$code = isset($output['code']) ? (int) $output['code'] : 200;
	http_response_code($code);
	echo json_encode($output);
	exit;
}

$db = checkDatabase();
if ($db === False) {
	eveStudioSendJson(Array(
		'code' => 500,
		'status' => 'fail',
		'message' => isset($GLOBALS['messages'][90003]) ? $GLOBALS['messages'][90003] : 'Database unavailable'
	));
}

$cookie = isset($_COOKIE['unetlab_session']) ? $_COOKIE['unetlab_session'] : '';
list($user, $tenant, $auth_output) = apiAuthorization($db, $cookie);
if ($user === False) {
	eveStudioSendJson($auth_output);
}

$forbidden = Array(
	'code' => 401,
	'status' => 'forbidden',
	'message' => isset($GLOBALS['messages'][90032]) ? $GLOBALS['messages'][90032] : 'Forbidden'
);

$method = strtoupper(isset($_SERVER['REQUEST_METHOD']) ? $_SERVER['REQUEST_METHOD'] : 'GET');
$action = isset($_GET['action']) ? trim((string) $_GET['action']) : '';
$raw_lab = isset($_GET['lab']) ? (string) $_GET['lab'] : '';

// Reject empty, null bytes, backslashes, traversal, or non-.unl paths
if ($raw_lab === '' || strpos($raw_lab, "\0") !== false || strpos($raw_lab, '\\') !== false || strpos($raw_lab, '..') !== false || !preg_match('/\.unl$/', $raw_lab)) {
	eveStudioSendJson(Array(
		'code' => 404,
		'status' => 'fail',
		'message' => isset($GLOBALS['messages'][60000]) ? $GLOBALS['messages'][60000] : 'Lab not found'
	));
}

$lab_file = '/'.ltrim($raw_lab, '/');
$real_base = realpath(BASE_LAB);
$real_lab = realpath(BASE_LAB.$lab_file);
if ($real_base === false || $real_lab === false || strpos($real_lab, $real_base.'/') !== 0 || !is_file($real_lab)) {
	eveStudioSendJson(Array(
		'code' => 404,
		'status' => 'fail',
		'message' => isset($GLOBALS['messages'][60000]) ? $GLOBALS['messages'][60000] : 'Lab not found'
	));
}

function eveStudioReadJsonBody() {
	$raw = file_get_contents('php://input');
	if ($raw === false || trim($raw) === '') {
		return null;
	}
	$decoded = json_decode($raw, true);
	return is_array($decoded) ? $decoded : null;
}

if ($method === 'GET' && ($action === 'ipplan' || $action === 'publish-data')) {
	try {
		$lab = new Lab($real_lab, $tenant);
	} catch (Exception $e) {
		eveStudioSendJson(Array(
			'code' => 400,
			'status' => 'fail',
			'message' => $e -> getMessage()
		));
	}

	if ($action === 'ipplan') {
		eveStudioSendJson(apiGetLabIpPlan($lab));
	} else {
		eveStudioSendJson(apiGetLabPublishData($lab));
	}
}

if (($method === 'PUT' && $action === 'ipplan') || ($method === 'POST' && $action === 'publish-bundle')) {
	if (!in_array($user['role'], Array('admin', 'editor'))) {
		eveStudioSendJson($forbidden);
	}

	$p = eveStudioReadJsonBody();
	if (!is_array($p)) {
		eveStudioSendJson(Array(
			'code' => 400,
			'status' => 'fail',
			'message' => 'Invalid JSON request body'
		));
	}

	if (!lockFile($real_lab)) {
		eveStudioSendJson(Array(
			'code' => 400,
			'status' => 'fail',
			'message' => isset($GLOBALS['messages'][60061]) ? $GLOBALS['messages'][60061] : 'Failed to lock lab file'
		));
	}

	try {
		$lab = new Lab($real_lab, $tenant);
		if ($action === 'ipplan') {
			$output = apiSaveLabIpPlan($lab, $p);
		} else {
			$output = apiCreatePublishZip($lab, $p);
		}
	} catch (Exception $e) {
		$msg_key = $e -> getMessage();
		$output = Array(
			'code' => 400,
			'status' => 'fail',
			'message' => isset($GLOBALS['messages'][$msg_key]) ? $GLOBALS['messages'][$msg_key] : $msg_key
		);
	} finally {
		unlockFile($real_lab);
	}

	eveStudioSendJson($output);
}

eveStudioSendJson(Array(
	'code' => 400,
	'status' => 'fail',
	'message' => 'Unsupported studio API action'
));
?>
