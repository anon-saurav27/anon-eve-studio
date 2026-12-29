<?php
# vim: syntax=php tabstop=4 softtabstop=0 noexpandtab laststatus=1 ruler

/**
 * html/includes/api_studio.php
 *
 * EVE Studio extensions: IP/Subnet planner persistence and GitHub/Website publisher.
 */

/**
 * Return the lab's saved IP plan.
 *
 * @param   Lab     $lab
 * @return  Array
 */
function apiGetLabIpPlan($lab) {
	$output = Array();
	$output['code'] = 200;
	$output['status'] = 'success';
	$output['message'] = 'IP plan loaded';
	$output['data'] = $lab -> getIpPlan();
	return $output;
}

/**
 * Persist the lab's IP plan inside the .unl file.
 *
 * @param   Lab     $lab
 * @param   Array   $p
 * @return  Array
 */
function apiSaveLabIpPlan($lab, $p) {
	$output = Array();
	if (!is_array($p)) {
		$output['code'] = 400;
		$output['status'] = 'fail';
		$output['message'] = 'Invalid IP plan payload';
		return $output;
	}

	$rc = $lab -> setIpPlan($p);
	if ($rc === 0) {
		$output['code'] = 200;
		$output['status'] = 'success';
		$output['message'] = 'IP plan saved';
		$output['data'] = $lab -> getIpPlan();
	} else {
		$output['code'] = 400;
		$output['status'] = 'fail';
		$output['message'] = isset($GLOBALS['messages'][$rc]) ? $GLOBALS['messages'][$rc] : 'Failed to save IP plan';
	}
	return $output;
}

/**
 * Helper to return raw .unl XML with the lab UUID attribute stripped for clean sharing.
 *
 * @param   Lab     $lab
 * @return  string
 */
function eveStudioGetCleanUnlXml($lab) {
	$lab_file = $lab -> getPath().'/'.$lab -> getFilename();
	if (!is_file($lab_file)) {
		return '';
	}
	$raw = file_get_contents($lab_file);
	if ($raw === false) {
		return '';
	}
	// Strip the lab UUID attribute on the root <lab ...> tag so imported copies get fresh UUIDs.
	$clean = preg_replace('/(<lab\b[^>]*?)\s+id="[^"]*"/i', '$1', $raw, 1);
	if ($clean === null) {
		return $raw;
	}
	return $clean;
}

/**
 * Sanitize a slug or config filename to prevent path traversal.
 *
 * @param   string  $name
 * @param   string  $fallback
 * @return  string
 */
function eveStudioSanitizeName($name, $fallback = 'lab') {
	$clean = preg_replace('/[^A-Za-z0-9._-]+/', '-', (string) $name);
	$clean = trim($clean, '.-_');
	if ($clean === '') {
		return $fallback;
	}
	return substr($clean, 0, 80);
}

/**
 * Collect all structured lab metadata, nodes, networks, links, configs, text objects,
 * IP plan, and cleaned .unl contents for client-side SVG/HTML/README/GitHub publishing.
 *
 * @param   Lab     $lab
 * @return  Array
 */
function apiGetLabPublishData($lab) {
	$output = Array();

	$nodes = Array();
	foreach ($lab -> getNodes() as $node_id => $node) {
		$ethernets = Array();
		foreach ($node -> getEthernets() as $if_id => $iface) {
			$ethernets[$if_id] = Array(
				'id' => (int) $if_id,
				'name' => $iface -> getName(),
				'network_id' => (int) $iface -> getNetworkId()
			);
		}
		$serials = Array();
		foreach ($node -> getSerials() as $if_id => $iface) {
			$remote_id = (int) $iface -> getRemoteId();
			$remote_if = (int) $iface -> getRemoteIf();
			$remote_if_name = '';
			if ($remote_id > 0 && isset($lab -> getNodes()[$remote_id]) && isset($lab -> getNodes()[$remote_id] -> getSerials()[$remote_if])) {
				$remote_if_name = $lab -> getNodes()[$remote_id] -> getSerials()[$remote_if] -> getName();
			}
			$serials[$if_id] = Array(
				'id' => (int) $if_id,
				'name' => $iface -> getName(),
				'remote_id' => $remote_id,
				'remote_if' => $remote_if,
				'remote_if_name' => $remote_if_name
			);
		}

		$nodes[$node_id] = Array(
			'id' => (int) $node_id,
			'name' => $node -> getName(),
			'type' => $node -> getNType(),
			'template' => $node -> getTemplate(),
			'icon' => $node -> getIcon(),
			'image' => $node -> getImage(),
			'left' => (int) $node -> getLeft(),
			'top' => (int) $node -> getTop(),
			'status' => (int) $node -> getStatus(),
			'ethernet' => method_exists($node, 'getEthernetCount') ? (int) $node -> getEthernetCount() : count($ethernets),
			'serial' => method_exists($node, 'getSerialCount') ? (int) $node -> getSerialCount() : count($serials),
			'ram' => method_exists($node, 'getRam') ? (int) $node -> getRam() : 0,
			'cpu' => method_exists($node, 'getCpu') ? (int) $node -> getCpu() : 0,
			'config_data' => (string) $node -> getConfigData(),
			'interfaces' => Array(
				'ethernet' => $ethernets,
				'serial' => $serials
			)
		);
	}

	$networks = Array();
	foreach ($lab -> getNetworks() as $network_id => $network) {
		$networks[$network_id] = Array(
			'id' => (int) $network_id,
			'name' => $network -> getName(),
			'type' => $network -> getNType(),
			'left' => (int) $network -> getLeft(),
			'top' => (int) $network -> getTop(),
			'visibility' => (int) $network -> getVisibility(),
			'count' => (int) $network -> getCount(),
			'icon' => $network -> getIcon()
		);
	}

	$topology_resp = apiGetLabTopology($lab);
	$topology = (isset($topology_resp['data']) && is_array($topology_resp['data'])) ? $topology_resp['data'] : Array();

	$textobjects = Array();
	foreach ($lab -> getTextObjects() as $obj_id => $obj) {
		$textobjects[$obj_id] = Array(
			'id' => (int) $obj_id,
			'name' => $obj -> getName(),
			'type' => $obj -> getNType(),
			'data' => $obj -> getData()
		);
	}

	$clean_unl = eveStudioGetCleanUnlXml($lab);

	$output['code'] = 200;
	$output['status'] = 'success';
	$output['message'] = 'Publish data loaded';
	$output['data'] = Array(
		'lab' => Array(
			'name' => $lab -> getName(),
			'filename' => $lab -> getFilename(),
			'author' => html_entity_decode((string) $lab -> getAuthor(), ENT_QUOTES, 'UTF-8'),
			'description' => html_entity_decode((string) $lab -> getDescription(), ENT_QUOTES, 'UTF-8'),
			'body' => html_entity_decode((string) $lab -> getBody(), ENT_QUOTES, 'UTF-8'),
			'version' => (int) $lab -> getVersion(),
			'id' => $lab -> getId()
		),
		'nodes' => $nodes,
		'networks' => $networks,
		'topology' => $topology,
		'textobjects' => $textobjects,
		'ipplan' => $lab -> getIpPlan(),
		'unl_base64' => base64_encode($clean_unl)
	);
	return $output;
}

/**
 * Create a downloadable GitHub/Website ZIP bundle in /opt/unetlab/data/Exports/.
 *
 * @param   Lab     $lab
 * @param   Array   $p
 * @return  Array
 */
function apiCreatePublishZip($lab, $p) {
	$output = Array();
	if (!is_array($p)) {
		$output['code'] = 400;
		$output['status'] = 'fail';
		$output['message'] = 'Invalid publish bundle payload';
		return $output;
	}

	$slug = eveStudioSanitizeName(isset($p['slug']) ? $p['slug'] : $lab -> getName(), 'lab');
	$exports_dir = '/opt/unetlab/data/Exports';
	if (!is_dir($exports_dir)) {
		@mkdir($exports_dir, 0775, true);
	}
	if (!is_dir($exports_dir) || !is_writable($exports_dir)) {
		$output['code'] = 500;
		$output['status'] = 'error';
		$output['message'] = 'Exports directory is not writable: '.$exports_dir;
		return $output;
	}

	$zip_name = $slug.'-bundle-'.date('Ymd-His').'.zip';
	$zip_path = $exports_dir.'/'.$zip_name;
	if (is_file($zip_path)) {
		@unlink($zip_path);
	}

	$files = Array();
	if (!empty($p['readme'])) {
		$files['README.md'] = (string) $p['readme'];
	}
	if (!empty($p['svg'])) {
		$files['topology.svg'] = (string) $p['svg'];
	}
	if (!empty($p['html'])) {
		$files['topology.html'] = (string) $p['html'];
	}
	if (!empty($p['topology_json'])) {
		$files['topology.json'] = (string) $p['topology_json'];
	}
	if (!isset($p['include_unl']) || $p['include_unl']) {
		$clean_unl = eveStudioGetCleanUnlXml($lab);
		if ($clean_unl !== '') {
			$files[$slug.'.unl'] = $clean_unl;
		}
	}
	if (!empty($p['configs']) && is_array($p['configs'])) {
		foreach ($p['configs'] as $cfg_name => $cfg_body) {
			$safe_cfg = basename((string) $cfg_name);
			$safe_cfg = eveStudioSanitizeName($safe_cfg, 'node.cfg');
			if (!preg_match('/\.(cfg|txt|conf|vpc)$/i', $safe_cfg)) {
				$safe_cfg .= '.cfg';
			}
			$files['configs/'.$safe_cfg] = (string) $cfg_body;
		}
	}

	if (empty($files)) {
		$output['code'] = 400;
		$output['status'] = 'fail';
		$output['message'] = 'No files selected for bundle';
		return $output;
	}

	$created = false;
	if (class_exists('ZipArchive')) {
		$zip = new ZipArchive();
		if ($zip -> open($zip_path, ZipArchive::CREATE | ZipArchive::OVERWRITE) === true) {
			foreach ($files as $rel_path => $content) {
				$zip -> addFromString($rel_path, $content);
			}
			$zip -> close();
			$created = is_file($zip_path);
		}
	}

	if (!$created) {
		// Fallback to zip CLI if ZipArchive extension is unavailable
		$stage = sys_get_temp_dir().'/eve_bundle_'.uniqid();
		if (!@mkdir($stage, 0700, true)) {
			$output['code'] = 500;
			$output['status'] = 'error';
			$output['message'] = 'Failed to create temp staging directory';
			return $output;
		}
		foreach ($files as $rel_path => $content) {
			$target = $stage.'/'.$rel_path;
			$target_dir = dirname($target);
			if (!is_dir($target_dir)) {
				@mkdir($target_dir, 0700, true);
			}
			file_put_contents($target, $content);
		}
		$cmd = 'cd '.escapeshellarg($stage).' && zip -rq '.escapeshellarg($zip_path).' .';
		exec($cmd, $o, $rc);
		exec('rm -rf '.escapeshellarg($stage));
		$created = ($rc === 0 && is_file($zip_path));
	}

	if (!$created) {
		$output['code'] = 500;
		$output['status'] = 'error';
		$output['message'] = 'Failed to generate ZIP bundle';
		return $output;
	}

	@chmod($zip_path, 0644);
	$output['code'] = 200;
	$output['status'] = 'success';
	$output['message'] = 'Bundle created';
	$output['data'] = Array(
		'url' => '/Exports/'.$zip_name,
		'filename' => $zip_name,
		'file_count' => count($files)
	);
	return $output;
}
?>
