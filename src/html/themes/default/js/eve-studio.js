/* =========================================================================
 * EVE Studio — Topology IP Planner, Loopbacks, Crossing Avoidance & Publisher
 * Works cleanly inside EVE-NG 6.2.0-4 Community Edition (and exports
 * pure helper methods to Node.js for unit verification).
 * ========================================================================= */
(function (root) {
    'use strict';

    // ---------------------------------------------------------------------
    // Pure IP / CIDR Math, Ordering, Crossing Avoidance & Config Generators
    // ---------------------------------------------------------------------
    var DEFAULT_PLAN = {
        version: 1,
        style: {
            darkPill: true,
            showSubnets: true,
            showHostIps: true,
            rotatePills: true,
            showNodeNotes: true,
            showEmptyHints: true,
            skipLanAutoIp: true,
            lanAutoMode: 'private-lan',
            lanPrivateBase: '192.168',
            fontSize: 12
        },
        links: {},
        nodes: {}
    };

    function cloneObj(obj) {
        return JSON.parse(JSON.stringify(obj));
    }

    function clampFontSize(val) {
        var n = parseInt(val, 10);
        if (isNaN(n)) return 12;
        return Math.max(9, Math.min(20, n));
    }

    function normalizePlan(raw) {
        var plan = cloneObj(DEFAULT_PLAN);
        if (!raw || typeof raw !== 'object') {
            return plan;
        }
        if (raw.style && typeof raw.style === 'object') {
            Object.keys(DEFAULT_PLAN.style).forEach(function (k) {
                if (k === 'fontSize') {
                    plan.style.fontSize = clampFontSize(raw.style.fontSize);
                } else if (k === 'lanAutoMode') {
                    if (raw.style.lanAutoMode === 'private-lan' || raw.style.lanAutoMode === 'skip') {
                        plan.style.lanAutoMode = raw.style.lanAutoMode;
                    }
                } else if (k === 'lanPrivateBase') {
                    if (raw.style.lanPrivateBase === '192.168' || raw.style.lanPrivateBase === '10' || raw.style.lanPrivateBase === '172.16') {
                        plan.style.lanPrivateBase = raw.style.lanPrivateBase;
                    }
                } else if (typeof raw.style[k] === 'boolean') {
                    plan.style[k] = raw.style[k];
                }
            });
        }
        if (raw.links && typeof raw.links === 'object' && !Array.isArray(raw.links)) {
            plan.links = raw.links;
        }
        if (raw.nodes && typeof raw.nodes === 'object' && !Array.isArray(raw.nodes)) {
            plan.nodes = raw.nodes;
        }
        return plan;
    }

    function ipToInt(ip) {
        if (typeof ip !== 'string') return null;
        var m = ip.trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
        if (!m) return null;
        var parts = [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10), parseInt(m[4], 10)];
        for (var i = 0; i < 4; i++) {
            if (parts[i] < 0 || parts[i] > 255) return null;
        }
        return (((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + parts[3]) >>> 0;
    }

    function intToIp(num) {
        num = num >>> 0;
        return [
            (num >>> 24) & 255,
            (num >>> 16) & 255,
            (num >>> 8) & 255,
            num & 255
        ].join('.');
    }

    function prefixToMaskInt(prefix) {
        if (prefix === 0) return 0;
        return (0xFFFFFFFF << (32 - prefix)) >>> 0;
    }

    function parseCidr(cidr) {
        if (typeof cidr !== 'string') return null;
        var trimmed = cidr.trim();
        var m = trimmed.match(/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/);
        if (!m) return null;
        var ipInt = ipToInt(m[1]);
        var prefix = parseInt(m[2], 10);
        if (ipInt === null || prefix < 1 || prefix > 32) return null;

        var maskInt = prefixToMaskInt(prefix);
        var networkInt = (ipInt & maskInt) >>> 0;
        var size = Math.pow(2, 32 - prefix);
        var broadcastInt = (networkInt + size - 1) >>> 0;
        var firstHostInt, lastHostInt, hostCount;

        if (prefix === 32) {
            firstHostInt = networkInt;
            lastHostInt = networkInt;
            hostCount = 1;
        } else if (prefix === 31) {
            firstHostInt = networkInt;
            lastHostInt = broadcastInt;
            hostCount = 2;
        } else {
            firstHostInt = (networkInt + 1) >>> 0;
            lastHostInt = (broadcastInt - 1) >>> 0;
            hostCount = Math.max(0, size - 2);
        }

        return {
            input: trimmed,
            cidr: intToIp(networkInt) + '/' + prefix,
            ipInt: ipInt,
            prefix: prefix,
            maskInt: maskInt,
            maskStr: intToIp(maskInt),
            networkInt: networkInt,
            networkStr: intToIp(networkInt),
            broadcastInt: broadcastInt,
            broadcastStr: intToIp(broadcastInt),
            firstHostInt: firstHostInt,
            firstHostStr: intToIp(firstHostInt),
            lastHostInt: lastHostInt,
            lastHostStr: intToIp(lastHostInt),
            size: size,
            hostCount: hostCount
        };
    }

    function defaultHostEndpoints(cidr) {
        var info = parseCidr(cidr);
        if (!info) return { a: '', b: '', aShort: '', bShort: '' };
        if (info.prefix === 32) {
            return {
                a: info.firstHostStr,
                b: info.firstHostStr,
                aShort: '.' + (info.firstHostInt & 255),
                bShort: '.' + (info.firstHostInt & 255)
            };
        }
        var aInt = info.firstHostInt;
        var bInt = (info.firstHostInt + 1 <= info.lastHostInt) ? (info.firstHostInt + 1) >>> 0 : info.lastHostInt;
        return {
            a: intToIp(aInt),
            b: intToIp(bInt),
            aShort: '.' + (aInt & 255),
            bShort: '.' + (bInt & 255)
        };
    }

    function resolveEndpointIp(cidr, suffixOrIp) {
        var info = parseCidr(cidr);
        if (!info) return '';
        var raw = (suffixOrIp === undefined || suffixOrIp === null) ? '' : String(suffixOrIp).trim();
        if (raw === '') return '';
        if (ipToInt(raw) !== null) return raw;

        var m = raw.match(/^\.?(\d{1,4})$/);
        if (m) {
            var n = parseInt(m[1], 10);
            if (info.prefix >= 24) {
                var candidateLastOctet = (info.networkInt & 0xFFFFFF00) >>> 0;
                var exactIp = (candidateLastOctet + n) >>> 0;
                if (n <= 255 && exactIp >= info.firstHostInt && exactIp <= info.lastHostInt) {
                    return intToIp(exactIp);
                }
            }
            if (info.prefix === 31) {
                var idx = Math.max(0, Math.min(1, n - 1));
                return intToIp((info.networkInt + idx) >>> 0);
            }
            var offsetIp = (info.networkInt + n) >>> 0;
            return intToIp(offsetIp);
        }
        return raw;
    }

    function shortIpLabel(fullIp, fallbackSuffix) {
        if (typeof fullIp === 'string' && ipToInt(fullIp) !== null) {
            return '.' + fullIp.split('.')[3];
        }
        if (typeof fallbackSuffix === 'string' && fallbackSuffix.trim() !== '') {
            var t = fallbackSuffix.trim();
            return t.charAt(0) === '.' ? t : ('.' + t);
        }
        return '';
    }

    function extractNodeNumber(name) {
        if (!name) return null;
        var m = String(name).match(/(\d+)/);
        if (!m) return null;
        var n = parseInt(m[1], 10);
        return (n >= 0 && n <= 99999) ? n : null;
    }

    function naturalCompare(a, b) {
        var sa = String(a || '').toLowerCase();
        var sb = String(b || '').toLowerCase();
        var ax = sa.match(/(\d+|\D+)/g) || [];
        var bx = sb.match(/(\d+|\D+)/g) || [];
        var len = Math.max(ax.length, bx.length);
        for (var i = 0; i < len; i++) {
            if (ax[i] === undefined) return -1;
            if (bx[i] === undefined) return 1;
            var na = /^\d+$/.test(ax[i]);
            var nb = /^\d+$/.test(bx[i]);
            if (na && nb) {
                var diff = parseInt(ax[i], 10) - parseInt(bx[i], 10);
                if (diff !== 0) return diff;
            } else if (ax[i] !== bx[i]) {
                return ax[i] < bx[i] ? -1 : 1;
            }
        }
        return 0;
    }

    // Canonical smaller -> bigger ordering for every link (e.g. R1 e0/2 <-> R8 e0/0).
    // Keeps field: 'a'|'b' mapped to link.source / link.destination so saved plans stay compatible.
    function getOrderedEndpoints(link, nodes) {
        nodes = nodes || {};
        var sId = String(link.source || '').replace('node', '');
        var dId = String(link.destination || '').replace('node', '');
        var sIsNode = (link.source_type === 'node') || (String(link.source || '').indexOf('node') === 0);
        var dIsNode = (link.destination_type === 'node') || (String(link.destination || '').indexOf('node') === 0);
        var sName = (sIsNode && nodes[sId]) ? nodes[sId].name : String(link.source || '');
        var dName = (dIsNode && nodes[dId]) ? nodes[dId].name : String(link.destination || '');

        var epSrc = {
            ref: link.source,
            id: sId,
            isNode: sIsNode,
            name: sName,
            iface: link.source_label || '',
            field: 'a'
        };
        var epDst = {
            ref: link.destination,
            id: dId,
            isNode: dIsNode,
            name: dName,
            iface: link.destination_label || '',
            field: 'b'
        };

        var shouldSwap = false;
        if (!epSrc.isNode && epDst.isNode) {
            shouldSwap = true;
        } else if (epSrc.isNode && epDst.isNode) {
            var n1 = extractNodeNumber(epSrc.name);
            var n2 = extractNodeNumber(epDst.name);
            if (n1 !== null && n2 !== null && n1 !== n2) {
                shouldSwap = n1 > n2;
            } else {
                var cmp = naturalCompare(epSrc.name, epDst.name);
                if (cmp > 0) {
                    shouldSwap = true;
                } else if (cmp === 0 && naturalCompare(epSrc.iface, epDst.iface) > 0) {
                    shouldSwap = true;
                }
            }
        }

        return shouldSwap
            ? { left: epDst, right: epSrc, swapped: true }
            : { left: epSrc, right: epDst, swapped: false };
    }

    function suggestRouterPairSubnet(nameA, nameB, fallbackIndex) {
        var n1 = extractNodeNumber(nameA);
        var n2 = extractNodeNumber(nameB);
        if (n1 !== null && n2 !== null && n1 !== n2 && n1 >= 1 && n1 <= 254 && n2 >= 1 && n2 <= 254) {
            var low = Math.min(n1, n2);
            var high = Math.max(n1, n2);
            var pair = parseInt('' + low + high, 10);
            if (pair >= 1 && pair <= 254) {
                return {
                    subnet: pair + '.1.1.0/24',
                    a: '.' + n1,
                    b: '.' + n2
                };
            }
            return {
                subnet: '10.' + low + '.' + high + '.0/24',
                a: '.' + n1,
                b: '.' + n2
            };
        }
        return suggestSequentialSubnet('10.0.0.0/30', fallbackIndex || 0);
    }

    function suggestSequentialSubnet(baseCidr, index) {
        var info = parseCidr(baseCidr);
        if (!info) info = parseCidr('10.0.0.0/30');
        var nextNetInt = (info.networkInt + (index * info.size)) >>> 0;
        var nextCidr = intToIp(nextNetInt) + '/' + info.prefix;
        var ep = defaultHostEndpoints(nextCidr);
        return { subnet: nextCidr, a: ep.aShort, b: ep.bShort };
    }

    function makeLinkKey(link) {
        if (!link) return '';
        if (link.network_id !== undefined && link.network_id !== null && String(link.network_id) !== '' && link.destination_type === 'node') {
            return 'net:' + String(link.network_id);
        }
        return 'iface:' + String(link.source || '') + ':' + String(link.source_label || '') + ':' + String(link.destination || '');
    }

    function normalizeCidrForPrefix(cidr, newPrefix) {
        var info = parseCidr(cidr);
        if (!info) return '10.1.1.0/' + newPrefix;
        var mask = prefixToMaskInt(newPrefix);
        return intToIp((info.ipInt & mask) >>> 0) + '/' + newPrefix;
    }

    function pruneIpPlan(plan, topology, nodes) {
        var clean = normalizePlan(plan);
        if (Array.isArray(topology) && topology.length > 0) {
            var activeLinks = {};
            topology.forEach(function (link) {
                activeLinks[makeLinkKey(link)] = true;
            });
            var nextLinks = {};
            Object.keys(clean.links || {}).forEach(function (k) {
                if (activeLinks[k]) nextLinks[k] = clean.links[k];
            });
            clean.links = nextLinks;
        }
        if (nodes && typeof nodes === 'object' && Object.keys(nodes).length > 0) {
            var nextNodes = {};
            Object.keys(clean.nodes || {}).forEach(function (nid) {
                if (Object.prototype.hasOwnProperty.call(nodes, nid)) {
                    nextNodes[nid] = clean.nodes[nid];
                }
            });
            clean.nodes = nextNodes;
        }
        return clean;
    }

    // ---------------------------------------------------------------------
    // Device Role Classification (Router / L2 Switch / Host) & LAN Detection
    // ---------------------------------------------------------------------
    function classifyNodeRole(node, nodeCfg) {
        if (nodeCfg && (nodeCfg.role === 'router' || nodeCfg.role === 'switch' || nodeCfg.role === 'host')) {
            return nodeCfg.role;
        }
        if (!node || typeof node !== 'object') return 'router';
        var type = String(node.type || '').toLowerCase();
        var tpl = String(node.template || '').toLowerCase();
        var img = String(node.image || '').toLowerCase();
        var icon = String(node.icon || '').toLowerCase();
        var name = String(node.name || '').toLowerCase().trim();

        // Hosts / PCs / Servers / VPCS
        if (type === 'vpcs' || tpl === 'vpcs') return 'host';
        if (/(desktop|laptop|pc|server|host|client|ipphone|workstation)/i.test(icon)) return 'host';
        if (/^(vpc|pc|host|client|srv|server)\d*\b/i.test(name)) return 'host';

        // L2 Switches / Hubs (keep L3 multilayer switches as router unless image/name indicates L2)
        var isL3SwitchIcon = /switch[\s_-]*l3/i.test(icon);
        var hasL2Hint = /(\bl2\b|linuxl2|viosl2|l2[-_]|iou.*l2|iol.*l2)/i.test(tpl + ' ' + img);
        if (/(viosl2|switch|iou.*l2|iol.*l2)/i.test(tpl)) return 'switch';
        if (hasL2Hint) return 'switch';
        if (/(switch|hub)/i.test(icon) && (!isL3SwitchIcon || hasL2Hint || /^l2/i.test(name))) return 'switch';
        if (/^(sw|switch|l2sw|hub)\d*\b/i.test(name)) return 'switch';

        return 'router';
    }

    function isLanLink(link, nodes, planNodes) {
        if (!link) return false;
        nodes = nodes || {};
        planNodes = planNodes || {};
        var sIsNode = (link.source_type === 'node') || (String(link.source || '').indexOf('node') === 0);
        var dIsNode = (link.destination_type === 'node') || (String(link.destination || '').indexOf('node') === 0);
        if (!sIsNode || !dIsNode) return true;

        var sId = String(link.source || '').replace('node', '');
        var dId = String(link.destination || '').replace('node', '');
        var sRole = classifyNodeRole(nodes[sId], planNodes[sId]);
        var dRole = classifyNodeRole(nodes[dId], planNodes[dId]);
        return (sRole === 'switch' || sRole === 'host' || dRole === 'switch' || dRole === 'host');
    }

    function formatLanSubnet(base, oct) {
        if (base === '10') return '10.' + oct + '.0.0/24';
        if (base === '172.16') return '172.16.' + oct + '.0/24';
        return '192.168.' + oct + '.0/24';
    }

    function formatLanGateway(base, oct) {
        if (base === '10') return '10.' + oct + '.0.1';
        if (base === '172.16') return '172.16.' + oct + '.1';
        return '192.168.' + oct + '.1';
    }

    function formatLanBaseLabel(base) {
        if (base === '10') return '10.x.0.0/24';
        if (base === '172.16') return '172.16.x.0/24';
        return '192.168.x.0/24';
    }

    // ---------------------------------------------------------------------
    // Shared Private LAN Broadcast-Domain Auto-IP Engine
    // One private /24 per L2 switch LAN: gateway .1 on router, host IPs on
    // PCs (with default gateway), blank on L2 switchports, single subnet pill.
    // ---------------------------------------------------------------------
    function computeLanAssignments(topology, nodes, existingLinks, options) {
        topology = topology || [];
        nodes = nodes || {};
        existingLinks = existingLinks || {};
        options = options || {};
        var base = (options.lanPrivateBase === '10' || options.lanPrivateBase === '172.16') ? options.lanPrivateBase : '192.168';
        var planNodes = options.planNodes || {};

        var usedOctetRe = (base === '10')
            ? /^10\.(\d{1,3})\.0\./
            : (base === '172.16' ? /^172\.16\.(\d{1,3})\./ : /^192\.168\.(\d{1,3})\./);

        var usedThirdOctets = {};
        Object.keys(existingLinks).forEach(function (k) {
            var sub = existingLinks[k] && existingLinks[k].subnet;
            if (!sub) return;
            var m = String(sub).match(usedOctetRe);
            if (m) usedThirdOctets[parseInt(m[1], 10)] = true;
        });

        function allocPrivateOctet(preferredNum) {
            if (preferredNum !== null && preferredNum >= 1 && preferredNum <= 254 && !usedThirdOctets[preferredNum]) {
                usedThirdOctets[preferredNum] = true;
                return preferredNum;
            }
            for (var oct = 10; oct <= 254; oct++) {
                if (!usedThirdOctets[oct]) {
                    usedThirdOctets[oct] = true;
                    return oct;
                }
            }
            for (var oct2 = 1; oct2 <= 9; oct2++) {
                if (!usedThirdOctets[oct2]) {
                    usedThirdOctets[oct2] = true;
                    return oct2;
                }
            }
            return 100;
        }

        function nodeRefId(ref) {
            return String(ref || '').replace(/^node/, '');
        }
        function isNodeRef(type, ref) {
            return (type === 'node') || (String(ref || '').indexOf('node') === 0);
        }

        // Build adjacency among switch nodes for BFS broadcast-domain grouping
        var switchAdj = {};
        var switchIds = {};
        Object.keys(nodes).forEach(function (nid) {
            if (classifyNodeRole(nodes[nid], planNodes[String(nid)]) === 'switch') {
                switchIds[String(nid)] = true;
                switchAdj[String(nid)] = [];
            }
        });

        topology.forEach(function (link) {
            if (!isNodeRef(link.source_type, link.source) || !isNodeRef(link.destination_type, link.destination)) return;
            var sId = nodeRefId(link.source);
            var dId = nodeRefId(link.destination);
            if (switchIds[sId] && switchIds[dId]) {
                switchAdj[sId].push(dId);
                switchAdj[dId].push(sId);
            }
        });

        var visitedSw = {};
        var assignments = {};
        var handledKeys = {};
        var lanCount = 0;

        function assignDomain(swSet, routerLinks, hostLinks) {
            if (routerLinks.length === 0 && hostLinks.length === 0) return;

            // Prefer first gateway router's number for the third/second octet
            var preferredOct = null;
            if (routerLinks.length > 0) {
                var rNode = nodes[routerLinks[0].routerId];
                var rNum = extractNodeNumber(rNode && rNode.name);
                if (rNum !== null && rNum >= 1 && rNum <= 254) preferredOct = rNum;
            }
            var oct = allocPrivateOctet(preferredOct);
            var subnet = formatLanSubnet(base, oct);
            var gatewayIp = routerLinks.length > 0 ? formatLanGateway(base, oct) : '';
            var usedHosts = {};
            var pillPlaced = false;
            lanCount++;

            // Sort links deterministically by node name
            routerLinks.sort(function (x, y) {
                return naturalCompare(nodes[x.routerId] && nodes[x.routerId].name, nodes[y.routerId] && nodes[y.routerId].name);
            });
            hostLinks.sort(function (x, y) {
                return naturalCompare(nodes[x.hostId] && nodes[x.hostId].name, nodes[y.hostId] && nodes[y.hostId].name);
            });

            // 1. Gateway router(s) <-> switch
            var nextGw = 1;
            routerLinks.forEach(function (rl) {
                if (usedHosts[nextGw]) {
                    while (usedHosts[nextGw] && nextGw < 254) nextGw++;
                }
                usedHosts[nextGw] = true;
                var entry = { subnet: subnet };
                entry[rl.routerField] = '.' + nextGw;
                entry[rl.switchField] = '';
                entry.hidePill = pillPlaced;
                pillPlaced = true;
                assignments[rl.key] = entry;
                handledKeys[rl.key] = true;
                nextGw++;
            });

            // 2. Switch <-> Host (PC / VPCS) sharing the exact same private /24
            var nextHost = 10;
            hostLinks.forEach(function (hl) {
                var hNode = nodes[hl.hostId];
                var hNum = extractNodeNumber(hNode && hNode.name);
                var hostOct;
                if (hNum !== null && hNum >= 2 && hNum <= 254 && !usedHosts[hNum]) {
                    hostOct = hNum;
                } else {
                    while (usedHosts[nextHost] && nextHost < 254) nextHost++;
                    hostOct = nextHost;
                }
                usedHosts[hostOct] = true;
                var entry = { subnet: subnet };
                entry[hl.hostField] = '.' + hostOct;
                entry[hl.switchField] = '';
                if (gatewayIp) entry.gateway = gatewayIp;
                entry.hidePill = pillPlaced;
                pillPlaced = true;
                assignments[hl.key] = entry;
                handledKeys[hl.key] = true;
            });
        }

        // Case A: Switch-based L2 broadcast domains (BFS over connected switches)
        Object.keys(switchIds).sort(function (a, b) {
            return naturalCompare(nodes[a] && nodes[a].name, nodes[b] && nodes[b].name);
        }).forEach(function (startSw) {
            if (visitedSw[startSw]) return;
            var swSet = {};
            var q = [startSw];
            visitedSw[startSw] = true;
            swSet[startSw] = true;
            while (q.length > 0) {
                var cur = q.shift();
                (switchAdj[cur] || []).forEach(function (nbr) {
                    if (!visitedSw[nbr]) {
                        visitedSw[nbr] = true;
                        swSet[nbr] = true;
                        q.push(nbr);
                    }
                });
            }

            var routerLinks = [];
            var hostLinks = [];
            topology.forEach(function (link) {
                if (!isNodeRef(link.source_type, link.source) || !isNodeRef(link.destination_type, link.destination)) return;
                var key = makeLinkKey(link);
                var sId = nodeRefId(link.source);
                var dId = nodeRefId(link.destination);
                var sIn = !!swSet[sId];
                var dIn = !!swSet[dId];
                if (sIn && dIn) {
                    handledKeys[key] = true; // switch-to-switch trunk: leave unlabeled
                    return;
                }
                if (!sIn && !dIn) return;
                var swField = sIn ? 'a' : 'b';
                var peerId = sIn ? dId : sId;
                var peerField = sIn ? 'b' : 'a';
                var peerRole = classifyNodeRole(nodes[peerId], planNodes[peerId]);
                if (peerRole === 'router') {
                    routerLinks.push({ key: key, routerId: peerId, routerField: peerField, switchField: swField });
                } else if (peerRole === 'host') {
                    hostLinks.push({ key: key, hostId: peerId, hostField: peerField, switchField: swField });
                }
            });

            assignDomain(swSet, routerLinks, hostLinks);
        });

        // Case B: Direct Router <-> Host links (no switch in between)
        topology.forEach(function (link) {
            var key = makeLinkKey(link);
            if (handledKeys[key]) return;
            if (!isNodeRef(link.source_type, link.source) || !isNodeRef(link.destination_type, link.destination)) return;
            var sId = nodeRefId(link.source);
            var dId = nodeRefId(link.destination);
            var sRole = classifyNodeRole(nodes[sId], planNodes[sId]);
            var dRole = classifyNodeRole(nodes[dId], planNodes[dId]);
            if ((sRole === 'router' && dRole === 'host') || (sRole === 'host' && dRole === 'router')) {
                var rId = sRole === 'router' ? sId : dId;
                var rField = sRole === 'router' ? 'a' : 'b';
                var hId = sRole === 'host' ? sId : dId;
                var hField = sRole === 'host' ? 'a' : 'b';
                var rNum = extractNodeNumber(nodes[rId] && nodes[rId].name);
                var oct = allocPrivateOctet((rNum !== null && rNum >= 1 && rNum <= 254) ? rNum : null);
                var hNum = extractNodeNumber(nodes[hId] && nodes[hId].name);
                var hostOct = (hNum !== null && hNum >= 2 && hNum <= 254) ? hNum : 10;
                var entry = {
                    subnet: formatLanSubnet(base, oct),
                    gateway: formatLanGateway(base, oct),
                    hidePill: false
                };
                entry[rField] = '.1';
                entry[hField] = '.' + hostOct;
                assignments[key] = entry;
                handledKeys[key] = true;
                lanCount++;
            }
        });

        return { assignments: assignments, lanCount: lanCount };
    }

    // ---------------------------------------------------------------------
    // Crossing Avoidance & Automatic Pill De-Overlap
    // ---------------------------------------------------------------------
    function segmentIntersection(p1, p2, p3, p4) {
        var dx1 = p2.x - p1.x, dy1 = p2.y - p1.y;
        var dx2 = p4.x - p3.x, dy2 = p4.y - p3.y;
        var denom = dx1 * dy2 - dy1 * dx2;
        if (Math.abs(denom) < 1e-6) return null;
        var t = ((p3.x - p1.x) * dy2 - (p3.y - p1.y) * dx2) / denom;
        var u = ((p3.x - p1.x) * dy1 - (p3.y - p1.y) * dx1) / denom;
        if (t > 0.08 && t < 0.92 && u > 0.08 && u < 0.92) {
            return { x: p1.x + t * dx1, y: p1.y + t * dy1, t: t, u: u };
        }
        return null;
    }

    function computeAutoPillLocations(segments, planLinks, fontSize) {
        // segments: [{ key, p1: {x,y}, p2: {x,y} }]
        // returns: map { [key]: location in [0.25..0.75] }
        planLinks = planLinks || {};
        var scale = clampFontSize(fontSize) / 12;
        var minDx = 88 * scale;
        var minDy = 30 * scale;
        var crossPad = 42 * scale;
        var locs = {};
        var placed = [];
        var crossingsByKey = {};

        segments.forEach(function (s) {
            crossingsByKey[s.key] = [];
        });

        for (var i = 0; i < segments.length; i++) {
            for (var j = i + 1; j < segments.length; j++) {
                var hit = segmentIntersection(segments[i].p1, segments[i].p2, segments[j].p1, segments[j].p2);
                if (hit) {
                    crossingsByKey[segments[i].key].push({ x: hit.x, y: hit.y, t: hit.t });
                    crossingsByKey[segments[j].key].push({ x: hit.x, y: hit.y, t: hit.u });
                }
            }
        }

        function pointAt(seg, t) {
            return {
                x: seg.p1.x + (seg.p2.x - seg.p1.x) * t,
                y: seg.p1.y + (seg.p2.y - seg.p1.y) * t
            };
        }

        // Reserve manual positions first
        segments.forEach(function (seg) {
            var cfg = planLinks[seg.key];
            if (cfg && typeof cfg.pos === 'number' && isFinite(cfg.pos)) {
                var manual = Math.max(0.25, Math.min(0.75, cfg.pos));
                locs[seg.key] = manual;
                placed.push({ key: seg.key, pt: pointAt(seg, manual) });
            }
        });

        var candidates = [0.50, 0.35, 0.65, 0.30, 0.70, 0.41, 0.59];
        segments.forEach(function (seg) {
            if (locs[seg.key] !== undefined) return;
            var hits = crossingsByKey[seg.key] || [];
            var hasCenterHit = hits.some(function (h) { return h.t >= 0.32 && h.t <= 0.68; });

            var bestT = 0.50;
            var bestScore = -1e9;

            for (var c = 0; c < candidates.length; c++) {
                var t = candidates[c];
                var pt = pointAt(seg, t);
                var collides = false;
                var minDist = 1e6;

                for (var p = 0; p < placed.length; p++) {
                    var dx = Math.abs(pt.x - placed[p].pt.x);
                    var dy = Math.abs(pt.y - placed[p].pt.y);
                    var d = Math.sqrt(dx * dx + dy * dy);
                    if (d < minDist) minDist = d;
                    if (dx < minDx && dy < minDy) collides = true;
                }

                for (var k = 0; k < hits.length; k++) {
                    var hdx = pt.x - hits[k].x;
                    var hdy = pt.y - hits[k].y;
                    var hd = Math.sqrt(hdx * hdx + hdy * hdy);
                    if (hd < minDist) minDist = hd;
                    if (hd < crossPad) collides = true;
                }

                // Prefer 0.50 strongly when clear
                var score = minDist + (collides ? -10000 : 0) - Math.abs(t - 0.50) * 60;
                if (c === 0 && !collides && !hasCenterHit) {
                    bestT = 0.50;
                    break;
                }
                if (score > bestScore) {
                    bestScore = score;
                    bestT = t;
                }
            }

            locs[seg.key] = bestT;
            placed.push({ key: seg.key, pt: pointAt(seg, bestT) });
        });

        return locs;
    }

    // ---------------------------------------------------------------------
    // Structured Loopbacks / LANs Helpers (Backward-Compatible with notes)
    // ---------------------------------------------------------------------
    function getNodeLoopbacks(nodeCfg) {
        if (!nodeCfg || typeof nodeCfg !== 'object') return [];
        if (Array.isArray(nodeCfg.loopbacks)) {
            return nodeCfg.loopbacks.filter(function (lb) {
                return lb && String(lb.cidr || '').trim() !== '';
            }).map(function (lb, idx) {
                return {
                    name: String(lb.name || ('Loopback' + idx)).trim(),
                    cidr: String(lb.cidr).trim()
                };
            });
        }
        // Migrate legacy plain-text notes lines
        if (nodeCfg.notes && String(nodeCfg.notes).trim() !== '') {
            var lines = String(nodeCfg.notes).split(/\r?\n/);
            var out = [];
            lines.forEach(function (ln, idx) {
                var t = ln.trim();
                if (!t) return;
                out.push({ name: 'Loopback' + idx, cidr: t });
            });
            return out;
        }
        return [];
    }

    function formatNodeLoopbacksText(nodeCfg) {
        var lbs = getNodeLoopbacks(nodeCfg);
        if (lbs.length > 0) {
            return lbs.map(function (lb) { return lb.cidr; }).join('\n');
        }
        return (nodeCfg && nodeCfg.notes) ? String(nodeCfg.notes).trim() : '';
    }

    function makeQuickLoopbacks(nodeName, kind) {
        var n = extractNodeNumber(nodeName);
        if (n === null || n < 1 || n > 254) n = 1;
        if (kind === 'rid') {
            return [{ name: 'Loopback0', cidr: n + '.' + n + '.' + n + '.' + n + '/32' }];
        }
        return [
            { name: 'Loopback1', cidr: (n * 10 <= 254 ? n * 10 : 10) + '.1.1.0/24' },
            { name: 'Loopback2', cidr: (n * 10 <= 254 ? n * 10 : 10) + '.1.2.0/24' },
            { name: 'Loopback3', cidr: (n * 10 <= 254 ? n * 10 : 10) + '.1.3.0/24' }
        ];
    }

    // ---------------------------------------------------------------------
    // CLI Config Generation
    // ---------------------------------------------------------------------
    function expandInterfaceName(ifLabel, os) {
        var name = String(ifLabel || '').trim();
        if (!name) return 'Ethernet0/0';
        if (os === 'ios' || os === 'iosxe' || os === 'nxos' || os === 'eos') {
            if (/^e(\d+\/\d+)$/i.test(name)) return 'Ethernet' + name.slice(1);
            if (/^g(\d+\/\d+(?:\/\d+)?)$/i.test(name)) return 'GigabitEthernet' + name.slice(1);
            if (/^f(\d+\/\d+)$/i.test(name)) return 'FastEthernet' + name.slice(1);
            if (/^s(\d+\/\d+)$/i.test(name)) return 'Serial' + name.slice(1);
        }
        if (os === 'iosxr') {
            if (/^g(\d+\/\d+\/\d+\/\d+)$/i.test(name)) return 'GigabitEthernet' + name.slice(1);
            if (/^gi/i.test(name)) return name;
        }
        return name;
    }

    function guessNodeOs(node) {
        if (!node) return 'ios';
        var tpl = String(node.template || '').toLowerCase();
        var type = String(node.type || '').toLowerCase();
        if (type === 'vpcs' || tpl === 'vpcs') return 'vpcs';
        if (tpl.indexOf('xrv') !== -1) return 'iosxr';
        if (tpl.indexOf('nxos') !== -1 || tpl.indexOf('titanium') !== -1) return 'nxos';
        if (tpl.indexOf('veos') !== -1) return 'eos';
        if (tpl.indexOf('vmx') !== -1 || tpl.indexOf('vsrx') !== -1 || tpl.indexOf('vqfx') !== -1 || tpl.indexOf('juniper') !== -1) return 'junos';
        if (tpl.indexOf('vyos') !== -1) return 'vyos';
        if (tpl.indexOf('mikrotik') !== -1) return 'mikrotik';
        if (tpl.indexOf('linux') !== -1 || tpl.indexOf('ubuntu') !== -1 || tpl.indexOf('alpine') !== -1) return 'linux';
        return 'ios';
    }

    function parseLoopbacksForCli(nodeCfg, nodeName) {
        var lbs = getNodeLoopbacks(nodeCfg);
        var nodeNum = extractNodeNumber(nodeName) || 1;
        var out = [];
        lbs.forEach(function (lb, idx) {
            var cidrInfo = parseCidr(lb.cidr);
            if (!cidrInfo) return;
            var hostIp = (cidrInfo.prefix === 32)
                ? cidrInfo.networkStr
                : resolveEndpointIp(cidrInfo.cidr, '.' + nodeNum);
            if (!hostIp) hostIp = cidrInfo.firstHostStr;
            out.push({
                name: lb.name || ('Loopback' + idx),
                raw: lb.cidr,
                ip: hostIp,
                prefix: cidrInfo.prefix,
                mask: cidrInfo.maskStr
            });
        });
        return out;
    }

    function getNodeInterfacesFromPlan(nodeId, nodes, topology, plan) {
        var nodeKey = 'node' + nodeId;
        var list = [];
        (topology || []).forEach(function (link) {
            var key = makeLinkKey(link);
            var cfg = (plan.links && plan.links[key]) || null;
            if (!cfg || !cfg.subnet) return;
            var info = parseCidr(cfg.subnet);
            if (!info) return;

            if (link.source === nodeKey) {
                var rawA = (cfg.a === undefined || cfg.a === null) ? '' : String(cfg.a).trim();
                if (rawA === '') return;
                var peerId = String(link.destination || '').replace('node', '');
                var peerName = (link.destination_type === 'node' && nodes[peerId]) ? nodes[peerId].name : link.destination;
                list.push({
                    iface: link.source_label,
                    subnet: info.cidr,
                    ip: resolveEndpointIp(cfg.subnet, rawA),
                    prefix: info.prefix,
                    mask: info.maskStr,
                    gateway: cfg.gateway || '',
                    peer: peerName,
                    peerIface: link.destination_label || ''
                });
            } else if (link.destination === nodeKey) {
                var rawB = (cfg.b === undefined || cfg.b === null) ? '' : String(cfg.b).trim();
                if (rawB === '') return;
                var peerId2 = String(link.source || '').replace('node', '');
                var peerName2 = (link.source_type === 'node' && nodes[peerId2]) ? nodes[peerId2].name : link.source;
                list.push({
                    iface: link.destination_label,
                    subnet: info.cidr,
                    ip: resolveEndpointIp(cfg.subnet, rawB),
                    prefix: info.prefix,
                    mask: info.maskStr,
                    gateway: cfg.gateway || '',
                    peer: peerName2,
                    peerIface: link.source_label || ''
                });
            }
        });
        return list;
    }

    function generateNodeCliConfig(nodeId, nodes, topology, plan) {
        var node = nodes[nodeId];
        if (!node) return '';
        var nodeCfg = (plan.nodes && plan.nodes[String(nodeId)]) || {};
        var os = nodeCfg.os || guessNodeOs(node);
        var ifaces = getNodeInterfacesFromPlan(nodeId, nodes, topology, plan);
        var loopbacks = parseLoopbacksForCli(nodeCfg, node.name);
        var lines = [];

        if (os === 'vpcs') {
            lines.push('set pcname ' + node.name);
            if (ifaces.length > 0) {
                var vpLine = 'ip ' + ifaces[0].ip + '/' + ifaces[0].prefix;
                if (ifaces[0].gateway) vpLine += ' ' + ifaces[0].gateway;
                lines.push(vpLine);
            }
            lines.push('save');
            return lines.join('\n');
        }

        if (os === 'linux') {
            lines.push('# ' + node.name + ' (Linux iproute2)');
            var linuxGw = '';
            ifaces.forEach(function (it) {
                lines.push('sudo ip addr add ' + it.ip + '/' + it.prefix + ' dev ' + it.iface);
                lines.push('sudo ip link set ' + it.iface + ' up');
                if (!linuxGw && it.gateway) linuxGw = it.gateway;
            });
            if (linuxGw) lines.push('sudo ip route replace default via ' + linuxGw);
            loopbacks.forEach(function (lb) {
                lines.push('sudo ip addr add ' + lb.ip + '/' + lb.prefix + ' dev lo');
            });
            return lines.join('\n');
        }

        if (os === 'junos') {
            lines.push('set system host-name ' + node.name);
            ifaces.forEach(function (it) {
                lines.push('set interfaces ' + it.iface + ' unit 0 description "to ' + it.peer + (it.peerIface ? ' ' + it.peerIface : '') + '"');
                lines.push('set interfaces ' + it.iface + ' unit 0 family inet address ' + it.ip + '/' + it.prefix);
            });
            loopbacks.forEach(function (lb, idx) {
                lines.push('set interfaces lo0 unit ' + idx + ' family inet address ' + lb.ip + '/' + lb.prefix);
            });
            lines.push('commit');
            return lines.join('\n');
        }

        if (os === 'vyos') {
            lines.push('configure');
            lines.push('set system host-name ' + node.name);
            ifaces.forEach(function (it) {
                lines.push('set interfaces ethernet ' + it.iface + ' address ' + it.ip + '/' + it.prefix);
                lines.push('set interfaces ethernet ' + it.iface + ' description "to ' + it.peer + '"');
            });
            loopbacks.forEach(function (lb) {
                lines.push('set interfaces loopback lo address ' + lb.ip + '/' + lb.prefix);
            });
            lines.push('commit');
            lines.push('save');
            return lines.join('\n');
        }

        if (os === 'mikrotik') {
            lines.push('/system identity set name=' + node.name);
            ifaces.forEach(function (it) {
                lines.push('/ip address add address=' + it.ip + '/' + it.prefix + ' interface=' + it.iface + ' comment="to ' + it.peer + '"');
            });
            loopbacks.forEach(function (lb, idx) {
                if (idx === 0) lines.push('/interface bridge add name=loopback0');
                lines.push('/ip address add address=' + lb.ip + '/' + lb.prefix + ' interface=loopback0');
            });
            return lines.join('\n');
        }

        // Cisco IOS / IOL / IOS-XE / IOS-XR / NX-OS / Arista EOS
        lines.push('configure terminal');
        lines.push('hostname ' + node.name);
        lines.push('!');
        ifaces.forEach(function (it) {
            lines.push('interface ' + expandInterfaceName(it.iface, os));
            lines.push(' description to ' + it.peer + (it.peerIface ? ' ' + it.peerIface : ''));
            if (os === 'nxos' || os === 'eos') {
                if (os === 'nxos') lines.push(' no switchport');
                lines.push(' ip address ' + it.ip + '/' + it.prefix);
            } else if (os === 'iosxr') {
                lines.push(' ipv4 address ' + it.ip + ' ' + it.mask);
            } else {
                lines.push(' ip address ' + it.ip + ' ' + it.mask);
            }
            lines.push(' no shutdown');
            lines.push('!');
        });
        loopbacks.forEach(function (lb) {
            lines.push('interface ' + lb.name);
            if (os === 'iosxr') {
                lines.push(' ipv4 address ' + lb.ip + ' ' + lb.mask);
            } else if (os === 'nxos' || os === 'eos') {
                lines.push(' ip address ' + lb.ip + '/' + lb.prefix);
            } else {
                lines.push(' ip address ' + lb.ip + ' ' + lb.mask);
            }
            lines.push('!');
        });
        lines.push('end');
        lines.push(os === 'iosxr' ? 'commit' : 'write memory');
        return lines.join('\n');
    }

    function escapeXml(str) {
        return String(str === undefined || str === null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function slugify(str) {
        var s = String(str || 'lab').toLowerCase().trim()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
        return s || 'lab';
    }

    function utf8ToBase64(str) {
        if (typeof Buffer !== 'undefined') {
            return Buffer.from(str, 'utf8').toString('base64');
        }
        return btoa(unescape(encodeURIComponent(str)));
    }

    function normalizeAngleDeg(deg) {
        while (deg > 90) deg -= 180;
        while (deg < -90) deg += 180;
        return deg;
    }

    // ---------------------------------------------------------------------
    // Vector SVG Topology Generator
    // ---------------------------------------------------------------------
    function parseCustomShapesForSvg(textobjects) {
        var shapes = [];
        if (!textobjects) return shapes;
        Object.keys(textobjects).forEach(function (k) {
            var obj = textobjects[k];
            var html = (obj && obj.data) ? String(obj.data) : '';
            var isShape = html.indexOf('customShape') !== -1;
            var isText = html.indexOf('customText') !== -1;
            if (!isShape && !isText) return;

            function readStyle(prop) {
                var re = new RegExp(prop + '\\s*:\\s*([^;"]+)', 'i');
                var m = html.match(re);
                return m ? m[1].trim() : '';
            }
            var borderRadius = readStyle('border-radius') || '8px';
            shapes.push({
                kind: isText ? 'text' : 'shape',
                left: parseFloat(readStyle('left')) || 0,
                top: parseFloat(readStyle('top')) || 0,
                width: parseFloat(readStyle('width')) || 120,
                height: parseFloat(readStyle('height')) || 80,
                bg: readStyle('background-color') || readStyle('background') || 'transparent',
                borderColor: readStyle('border-color') || '#64748b',
                borderWidth: parseFloat(readStyle('border-width')) || (isShape ? 2 : 0),
                dashed: (readStyle('border-style') || '').indexOf('dashed') !== -1,
                isCircle: borderRadius.indexOf('%') !== -1 && parseFloat(borderRadius) >= 40,
                color: readStyle('color') || '#f1f5f9',
                fontSize: parseFloat(readStyle('font-size')) || 14,
                text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
            });
        });
        return shapes;
    }

    function generateTopologySvg(pubData, plan, options) {
        options = options || {};
        plan = normalizePlan(plan);
        var dark = options.dark !== false;
        var fontSize = clampFontSize(plan.style.fontSize);
        var nodes = pubData.nodes || {};
        var networks = pubData.networks || {};
        var topology = pubData.topology || [];
        var shapes = parseCustomShapesForSvg(pubData.textobjects || {});

        var nodeSize = 54;
        var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        function expand(x, y, w, h) {
            if (x < minX) minX = x;
            if (y < minY) minY = y;
            if (x + w > maxX) maxX = x + w;
            if (y + h > maxY) maxY = y + h;
        }
        function endpointCenter(ref) {
            if (String(ref).indexOf('node') === 0) {
                var nid = String(ref).slice(4);
                if (nodes[nid]) return { x: nodes[nid].left + nodeSize / 2, y: nodes[nid].top + nodeSize / 2 };
            } else if (String(ref).indexOf('network') === 0) {
                var netid = String(ref).slice(7);
                if (networks[netid]) return { x: networks[netid].left + 28, y: networks[netid].top + 28 };
            }
            return null;
        }

        // Precompute topology geometry, pills, interface badges, and note bounds
        var items = [];
        var segments = [];
        topology.forEach(function (link) {
            var p1 = endpointCenter(link.source);
            var p2 = endpointCenter(link.destination);
            if (!p1 || !p2) return;
            var key = makeLinkKey(link);
            items.push({ link: link, key: key, p1: p1, p2: p2 });
            if (plan.links[key] && plan.links[key].subnet && !plan.links[key].hidePill && plan.style.showSubnets) {
                segments.push({ key: key, p1: p1, p2: p2 });
            }
        });

        var autoLocs = computeAutoPillLocations(segments, plan.links, fontSize);

        Object.keys(nodes).forEach(function (id) {
            var n = nodes[id];
            expand(n.left - 45, n.top - 40, nodeSize + 90, nodeSize + 90);
            var nodeCfg = (plan.nodes && plan.nodes[String(id)]) || {};
            var noteText = formatNodeLoopbacksText(nodeCfg);
            if (plan.style.showNodeNotes && noteText) {
                var cx = n.left + nodeSize / 2, cy = n.top + nodeSize / 2;
                var pos = nodeCfg.notesPos || 'left';
                var noteLines = noteText.split(/\r?\n/).map(function (ln) { return ln.trim(); });
                var nOffX = (typeof nodeCfg.dx === 'number' && isFinite(nodeCfg.dx)) ? nodeCfg.dx : 0;
                var nOffY = (typeof nodeCfg.dy === 'number' && isFinite(nodeCfg.dy)) ? nodeCfg.dy : 0;
                var nx = (pos === 'right' ? 34 : (pos === 'left' ? -34 : 0)) + nOffX;
                var step = Math.round(fontSize * 1.3);
                var startY = (pos === 'top' ? (-28 - (noteLines.length - 1) * step) : (pos === 'bottom' ? 50 : (-((noteLines.length - 1) * step / 2)))) + nOffY;
                var maxChars = 0;
                noteLines.forEach(function (ln) { if (ln.length > maxChars) maxChars = ln.length; });
                var textW = Math.max(24, maxChars * fontSize * 0.66 + 16);
                var textTop = cy + startY - fontSize;
                var textH = Math.max(fontSize + 8, (noteLines.length - 1) * step + fontSize + 10);
                var textLeft;
                if (pos === 'right') textLeft = cx + nx - 4;
                else if (pos === 'left') textLeft = cx + nx - textW + 4;
                else textLeft = cx + nx - textW / 2;
                expand(textLeft, textTop, textW, textH);
            }
        });
        Object.keys(networks).forEach(function (id) {
            var net = networks[id];
            if (net.visibility == 1 || net.count > 2 || String(net.type).indexOf('pnet') === 0) {
                expand(net.left - 40, net.top - 40, 120, 120);
            }
        });
        shapes.forEach(function (s) {
            expand(s.left - 20, s.top - 20, s.width + 40, s.height + 40);
        });

        items.forEach(function (item) {
            var link = item.link, key = item.key, p1 = item.p1, p2 = item.p2;
            var cfg = (plan.links && plan.links[key]) || null;

            function prepareBadge(pos, txt) {
                if (!txt) return null;
                var bx = p1.x + (p2.x - p1.x) * pos;
                var by = p1.y + (p2.y - p1.y) * pos;
                var h = Math.round(fontSize * 1.65);
                var bw = Math.max(34, txt.length * (fontSize * 0.62) + 12);
                expand(bx - bw / 2, by - h / 2, bw, h);
                return { x: bx, y: by, w: bw, h: h, txt: txt };
            }

            var sTxt = link.source_label || '';
            var dTxt = link.destination_label || '';
            if (cfg && cfg.subnet && plan.style.showHostIps) {
                var aShort = (cfg.a && String(cfg.a).trim() !== '') ? shortIpLabel(resolveEndpointIp(cfg.subnet, cfg.a), cfg.a) : '';
                var bShort = (cfg.b && String(cfg.b).trim() !== '') ? shortIpLabel(resolveEndpointIp(cfg.subnet, cfg.b), cfg.b) : '';
                if (sTxt && aShort) sTxt += ' ' + aShort;
                if (dTxt && bShort) dTxt += ' ' + bShort;
            }
            item.sBadge = prepareBadge(0.2, sTxt);
            item.dBadge = dTxt ? prepareBadge(0.8, dTxt) : null;

            if (cfg && cfg.subnet && !cfg.hidePill && plan.style.showSubnets) {
                var loc = autoLocs[key] !== undefined ? autoLocs[key] : 0.5;
                var offX = (typeof cfg.dx === 'number' && isFinite(cfg.dx)) ? cfg.dx : 0;
                var offY = (typeof cfg.dy === 'number' && isFinite(cfg.dy)) ? cfg.dy : 0;
                var mx = p1.x + (p2.x - p1.x) * loc + offX;
                var my = p1.y + (p2.y - p1.y) * loc + offY;
                var deg = plan.style.rotatePills ? normalizeAngleDeg(Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI) : 0;
                var ph = Math.round(fontSize * 1.8);
                var pw = Math.max(66, cfg.subnet.length * (fontSize * 0.64) + 16);
                var rad = deg * Math.PI / 180;
                var cosA = Math.abs(Math.cos(rad));
                var sinA = Math.abs(Math.sin(rad));
                var halfW = (pw * cosA + ph * sinA) / 2;
                var halfH = (pw * sinA + ph * cosA) / 2;
                expand(mx - halfW, my - halfH, halfW * 2, halfH * 2);
                item.pill = { x: mx, y: my, deg: deg, w: pw, h: ph, txt: cfg.subnet };
            }
        });

        if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 800; maxY = 450; }
        var pad = 40;
        var vx = Math.floor(minX - pad), vy = Math.floor(minY - pad);
        var vw = Math.max(480, Math.ceil(maxX - minX + pad * 2));
        var vh = Math.max(300, Math.ceil(maxY - minY + pad * 2));

        var bgColor = dark ? '#181f2e' : '#f8fafc';
        var gridColor = dark ? '#242e42' : '#e2e8f0';
        var wireEth = dark ? '#64748b' : '#0284c7';
        var textColor = dark ? '#f1f5f9' : '#0f172a';
        var pillBg = dark ? '#111827' : '#ffffff';
        var pillBorder = dark ? '#475569' : '#334155';
        var pillText = dark ? '#f8fafc' : '#0f172a';

        var svg = [];
        svg.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + vx + ' ' + vy + ' ' + vw + ' ' + vh + '" width="' + vw + '" height="' + vh + '" style="font-family: Consolas, Menlo, monospace;">');
        svg.push('<defs><pattern id="eveGrid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M 32 0 L 0 0 0 32" fill="none" stroke="' + gridColor + '" stroke-width="1"/></pattern></defs>');
        svg.push('<rect x="' + vx + '" y="' + vy + '" width="' + vw + '" height="' + vh + '" fill="' + bgColor + '"/>');
        svg.push('<rect x="' + vx + '" y="' + vy + '" width="' + vw + '" height="' + vh + '" fill="url(#eveGrid)"/>');
        svg.push('<text x="' + (vx + 18) + '" y="' + (vy + 26) + '" fill="' + (dark ? '#94a3b8' : '#475569') + '" font-size="14" font-weight="700">' + escapeXml((pubData.lab && pubData.lab.name) || 'EVE-NG Lab') + '</text>');

        shapes.forEach(function (s) {
            if (s.kind === 'shape') {
                var dash = s.dashed ? ' stroke-dasharray="8,5"' : '';
                if (s.isCircle) {
                    svg.push('<ellipse cx="' + (s.left + s.width / 2) + '" cy="' + (s.top + s.height / 2) + '" rx="' + (s.width / 2) + '" ry="' + (s.height / 2) + '" fill="' + escapeXml(s.bg) + '" fill-opacity="0.35" stroke="' + escapeXml(s.borderColor) + '" stroke-width="' + s.borderWidth + '"' + dash + '/>');
                } else {
                    svg.push('<rect x="' + s.left + '" y="' + s.top + '" width="' + s.width + '" height="' + s.height + '" rx="14" fill="' + escapeXml(s.bg) + '" fill-opacity="0.32" stroke="' + escapeXml(s.borderColor) + '" stroke-width="' + s.borderWidth + '"' + dash + '/>');
                }
            } else {
                svg.push('<text x="' + s.left + '" y="' + (s.top + s.fontSize) + '" fill="' + escapeXml(s.color) + '" font-size="' + s.fontSize + '" font-weight="700">' + escapeXml(s.text) + '</text>');
            }
        });

        items.forEach(function (item) {
            svg.push('<line x1="' + item.p1.x + '" y1="' + item.p1.y + '" x2="' + item.p2.x + '" y2="' + item.p2.y + '" stroke="' + (item.link.type === 'serial' ? '#eab308' : wireEth) + '" stroke-width="2.5"/>');
        });

        items.forEach(function (item) {
            function drawBadge(b) {
                if (!b) return;
                svg.push('<g transform="translate(' + b.x.toFixed(1) + ',' + b.y.toFixed(1) + ')">');
                svg.push('<rect x="' + (-b.w / 2).toFixed(1) + '" y="' + (-b.h / 2).toFixed(1) + '" width="' + b.w.toFixed(1) + '" height="' + b.h + '" rx="4" fill="#16a34a" stroke="#15803d" stroke-width="1"/>');
                svg.push('<text x="0" y="' + (fontSize * 0.35).toFixed(1) + '" text-anchor="middle" fill="#ffffff" font-size="' + fontSize + '" font-weight="700">' + escapeXml(b.txt) + '</text>');
                svg.push('</g>');
            }
            drawBadge(item.sBadge);
            drawBadge(item.dBadge);

            if (item.pill) {
                var p = item.pill;
                svg.push('<g transform="translate(' + p.x.toFixed(1) + ',' + p.y.toFixed(1) + ') rotate(' + p.deg.toFixed(1) + ')">');
                svg.push('<rect x="' + (-p.w / 2).toFixed(1) + '" y="' + (-p.h / 2).toFixed(1) + '" width="' + p.w.toFixed(1) + '" height="' + p.h + '" rx="4" fill="' + pillBg + '" stroke="' + pillBorder + '" stroke-width="1.2"/>');
                svg.push('<text x="0" y="' + (fontSize * 0.35).toFixed(1) + '" text-anchor="middle" fill="' + pillText + '" font-size="' + fontSize + '" font-weight="700">' + escapeXml(p.txt) + '</text>');
                svg.push('</g>');
            }
        });

        Object.keys(networks).forEach(function (id) {
            var net = networks[id];
            if (!(net.visibility == 1 || net.count > 2 || String(net.type).indexOf('pnet') === 0)) return;
            var cx = net.left + 28, cy = net.top + 28;
            svg.push('<g transform="translate(' + cx + ',' + cy + ')">');
            svg.push('<path d="M-20,10 C-28,10 -30,-2 -20,-6 C-20,-18 -4,-22 4,-14 C14,-20 26,-10 22,0 C30,4 28,12 18,12 Z" fill="' + (dark ? '#e2e8f0' : '#dbeafe') + '" stroke="' + (dark ? '#94a3b8' : '#3b82f6') + '" stroke-width="1.5"/>');
            svg.push('<text x="0" y="28" text-anchor="middle" fill="' + textColor + '" font-size="11" font-weight="600">' + escapeXml(net.name) + '</text>');
            svg.push('</g>');
        });

        Object.keys(nodes).forEach(function (id) {
            var n = nodes[id];
            var cx = n.left + nodeSize / 2, cy = n.top + nodeSize / 2;
            var iconLower = String(n.icon || '').toLowerCase();
            var tplLower = String(n.template || '').toLowerCase();
            var isSwitch = iconLower.indexOf('switch') !== -1 || tplLower.indexOf('l2') !== -1;
            var isFirewall = iconLower.indexOf('asa') !== -1 || iconLower.indexOf('firewall') !== -1 || tplLower.indexOf('asa') !== -1;
            var isPc = n.type === 'vpcs' || iconLower.indexOf('desktop') !== -1 || iconLower.indexOf('pc') !== -1 || iconLower.indexOf('server') !== -1;

            svg.push('<g class="eve-svg-node" data-node-id="' + id + '" transform="translate(' + cx + ',' + cy + ')" style="cursor:pointer;">');
            if (isSwitch) {
                svg.push('<rect x="-24" y="-14" width="48" height="28" rx="4" fill="#0284c7" stroke="#0f172a" stroke-width="1.5"/>');
                svg.push('<path d="M-15,-5 L15,-5 M11,-8 L15,-5 L11,-2 M15,5 L-15,5 M-11,2 L-15,5 L-11,8" stroke="#f8fafc" stroke-width="2" fill="none" stroke-linecap="round"/>');
            } else if (isFirewall) {
                svg.push('<rect x="-22" y="-17" width="44" height="34" rx="4" fill="#dc2626" stroke="#0f172a" stroke-width="1.5"/>');
                svg.push('<path d="M-22,-6 H22 M-22,6 H22 M-6,-17 V-6 M8,-6 V6 M-6,6 V17" stroke="#fecaca" stroke-width="1.5"/>');
            } else if (isPc) {
                svg.push('<rect x="-20" y="-16" width="40" height="26" rx="3" fill="#334155" stroke="#94a3b8" stroke-width="1.5"/>');
                svg.push('<rect x="-15" y="-12" width="30" height="18" rx="1" fill="#38bdf8"/>');
                svg.push('<rect x="-10" y="10" width="20" height="4" fill="#64748b"/>');
            } else {
                svg.push('<ellipse cx="0" cy="7" rx="23" ry="12" fill="#0369a1" stroke="#0f172a" stroke-width="1.5"/>');
                svg.push('<rect x="-23" y="-6" width="46" height="13" fill="#0369a1"/>');
                svg.push('<ellipse cx="0" cy="-6" rx="23" ry="12" fill="#38bdf8" stroke="#0f172a" stroke-width="1.5"/>');
                svg.push('<path d="M-12,-10 L-4,-7 M12,-2 L4,-5 M-12,-2 L-4,-5 M12,-10 L4,-7" stroke="#0f172a" stroke-width="2" stroke-linecap="round"/>');
            }
            svg.push('<text x="0" y="34" text-anchor="middle" fill="' + textColor + '" font-size="11.5" font-weight="700">' + escapeXml(n.name) + '</text>');

            var nodeCfg = (plan.nodes && plan.nodes[String(id)]) || {};
            var noteText = formatNodeLoopbacksText(nodeCfg);
            if (plan.style.showNodeNotes && noteText) {
                var pos = nodeCfg.notesPos || 'left';
                var noteLines = noteText.split(/\r?\n/);
                var nOffX = (typeof nodeCfg.dx === 'number' && isFinite(nodeCfg.dx)) ? nodeCfg.dx : 0;
                var nOffY = (typeof nodeCfg.dy === 'number' && isFinite(nodeCfg.dy)) ? nodeCfg.dy : 0;
                var nx = (pos === 'right' ? 34 : (pos === 'left' ? -34 : 0)) + nOffX;
                var anchor = pos === 'right' ? 'start' : (pos === 'left' ? 'end' : 'middle');
                var step = Math.round(fontSize * 1.3);
                var startY = (pos === 'top' ? (-28 - (noteLines.length - 1) * step) : (pos === 'bottom' ? 50 : (-((noteLines.length - 1) * step / 2)))) + nOffY;
                noteLines.forEach(function (ln, idx) {
                    svg.push('<text x="' + nx + '" y="' + (startY + idx * step) + '" text-anchor="' + anchor + '" fill="' + (dark ? '#e2e8f0' : '#0f172a') + '" font-size="' + fontSize + '" font-weight="600">' + escapeXml(ln.trim()) + '</text>');
                });
            }
            svg.push('</g>');
        });

        svg.push('</svg>');
        return svg.join('\n');
    }

    // ---------------------------------------------------------------------
    // README.md, topology.json & Standalone Interactive topology.html
    // ---------------------------------------------------------------------
    function getSortedLinks(topology, nodes) {
        return (topology || []).map(function (link) {
            return { link: link, ord: getOrderedEndpoints(link, nodes) };
        }).sort(function (x, y) {
            var c1 = naturalCompare(x.ord.left.name, y.ord.left.name);
            if (c1 !== 0) return c1;
            var c2 = naturalCompare(x.ord.right.name, y.ord.right.name);
            if (c2 !== 0) return c2;
            return naturalCompare(x.ord.left.iface, y.ord.left.iface);
        });
    }

    function buildTopologyJsonObject(pubData, plan) {
        var nodes = pubData.nodes || {};
        var topology = pubData.topology || [];
        var outNodes = [];
        Object.keys(nodes).forEach(function (id) {
            var n = nodes[id];
            var nCfg = (plan.nodes && plan.nodes[String(id)]) || {};
            outNodes.push({
                id: n.id,
                name: n.name,
                type: n.type,
                template: n.template,
                image: n.image,
                os: nCfg.os || guessNodeOs(n),
                loopbacks: getNodeLoopbacks(nCfg),
                notes: formatNodeLoopbacksText(nCfg),
                interfaces: getNodeInterfacesFromPlan(id, nodes, topology, plan)
            });
        });
        var outLinks = getSortedLinks(topology, nodes).map(function (row) {
            var key = makeLinkKey(row.link);
            var cfg = (plan.links && plan.links[key]) || {};
            var ipLeft = cfg.subnet ? resolveEndpointIp(cfg.subnet, cfg[row.ord.left.field]) : '';
            var ipRight = cfg.subnet ? resolveEndpointIp(cfg.subnet, cfg[row.ord.right.field]) : '';
            return {
                key: key,
                type: row.link.type,
                source: row.ord.left.name,
                source_interface: row.ord.left.iface,
                source_ip: ipLeft,
                destination: row.ord.right.name,
                destination_interface: row.ord.right.iface,
                destination_ip: ipRight,
                subnet: cfg.subnet || ''
            };
        });
        return {
            schema: 'eve-studio-topology/v1',
            generated_at: new Date().toISOString(),
            lab: pubData.lab || {},
            nodes: outNodes,
            links: outLinks,
            ipplan: plan
        };
    }

    function generateReadme(pubData, plan, slug, configsMap) {
        var lab = pubData.lab || {};
        var nodes = pubData.nodes || {};
        var topology = pubData.topology || [];
        var md = ['# ' + (lab.name || slug)];
        if (lab.description) { md.push(''); md.push(lab.description); }
        md.push('');
        if (lab.author) md.push('**Author:** ' + lab.author + '  ');
        md.push('**EVE-NG Lab File:** [`' + slug + '.unl`](./' + slug + '.unl)  ');
        md.push('**Interactive Viewer:** [`topology.html`](./topology.html)  ');
        md.push('');
        md.push('## Topology');
        md.push('');
        md.push('![Topology](./topology.svg)');
        md.push('');
        if (lab.body) { md.push('## Lab Notes'); md.push(''); md.push(lab.body); md.push(''); }

        md.push('## Device Inventory');
        md.push('');
        md.push('| Device | Type | Template | Loopbacks / LANs |');
        md.push('| --- | --- | --- | --- |');
        Object.keys(nodes).forEach(function (id) {
            var n = nodes[id];
            var nCfg = (plan.nodes && plan.nodes[String(id)]) || {};
            var lbs = getNodeLoopbacks(nCfg);
            var lbTxt = lbs.map(function (lb) { return lb.name + ': `' + lb.cidr + '`'; }).join('<br>');
            md.push('| **' + n.name + '** | ' + n.type + ' | `' + n.template + '` | ' + (lbTxt || '—') + ' |');
        });
        md.push('');

        md.push('## Link & IP Addressing Table');
        md.push('');
        md.push('| Side A | Interface | IP A | Subnet | Side B | Interface | IP B |');
        md.push('| --- | --- | --- | --- | --- | --- | --- |');
        getSortedLinks(topology, nodes).forEach(function (row) {
            var key = makeLinkKey(row.link);
            var cfg = (plan.links && plan.links[key]) || {};
            var ipA = cfg.subnet ? resolveEndpointIp(cfg.subnet, cfg[row.ord.left.field]) : '';
            var ipB = cfg.subnet ? resolveEndpointIp(cfg.subnet, cfg[row.ord.right.field]) : '';
            md.push('| ' + row.ord.left.name + ' | `' + (row.ord.left.iface || '-') + '` | `' + (ipA || '-') + '` | `' + (cfg.subnet || '-') + '` | ' + row.ord.right.name + ' | `' + (row.ord.right.iface || '-') + '` | `' + (ipB || '-') + '` |');
        });
        md.push('');

        if (configsMap && Object.keys(configsMap).length > 0) {
            md.push('## Configurations');
            md.push('');
            Object.keys(configsMap).forEach(function (fname) {
                md.push('<details>');
                md.push('<summary><b>' + fname + '</b></summary>');
                md.push('');
                md.push('```text');
                md.push(configsMap[fname]);
                md.push('```');
                md.push('');
                md.push('</details>');
                md.push('');
            });
        }

        md.push('## How to Import in EVE-NG');
        md.push('');
        md.push('1. Download `' + slug + '.unl`.');
        md.push('2. Open your EVE-NG web UI and click **Import** (or upload the file into `/opt/unetlab/labs/`).');
        md.push('3. Make sure matching node images are installed, open the lab, and boot the nodes.');
        md.push('');
        return md.join('\n');
    }

    function generateInteractiveHtml(pubData, plan, slug, svgStr, configsMap) {
        var payload = {
            lab: pubData.lab || { name: slug },
            slug: slug,
            topology: buildTopologyJsonObject(pubData, plan),
            configs: configsMap || {}
        };
        var jsonSafe = JSON.stringify(payload).replace(/</g, '\\u003c');
        var title = escapeXml((pubData.lab && pubData.lab.name) || slug);
        return [
            '<!DOCTYPE html>',
            '<html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/>',
            '<title>' + title + ' — EVE-NG Lab</title>',
            '<style>',
            'body{margin:0;background:#0b1120;color:#e2e8f0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}',
            'header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;background:#263339;border-bottom:1px solid #3f515a;}',
            'h1{margin:0;font-size:18px;color:#fff;} .sub{font-size:12px;color:#cbd5e1;margin-top:2px;}',
            '.btns a,.btns button{display:inline-block;background:#1c272c;color:#f8fafc;border:1px solid #4b5d66;border-radius:4px;padding:7px 12px;font-size:12px;text-decoration:none;cursor:pointer;margin-left:6px;}',
            '.btns .primary{background:#0066aa;border-color:#00558f;}',
            'main{display:grid;grid-template-columns:1fr 340px;gap:0;min-height:calc(100vh - 64px);}',
            '@media(max-width:900px){main{grid-template-columns:1fr;}}',
            '#stage{overflow:auto;padding:16px;background:#0f172a;display:flex;align-items:center;justify-content:center;}',
            '#stage svg{max-width:100%;height:auto;border-radius:6px;border:1px solid #334155;transform-origin:center center;}',
            'aside{background:#111827;border-left:1px solid #1e293b;padding:16px;overflow-y:auto;max-height:calc(100vh - 64px);}',
            'aside h2{font-size:14px;margin:0 0 8px 0;color:#38bdf8;}',
            'table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:12px;}',
            'th,td{text-align:left;padding:5px 6px;border-bottom:1px solid #1e293b;font-family:Consolas,monospace;}',
            'th{color:#94a3b8;font-size:11px;text-transform:uppercase;}',
            'pre{background:#020617;border:1px solid #1e293b;border-radius:4px;padding:10px;font-size:12px;overflow:auto;max-height:300px;color:#cbd5e1;}',
            '.chip{display:inline-block;background:#16a34a;color:#fff;padding:1px 6px;border-radius:3px;font-size:11px;font-weight:700;}',
            '</style></head><body>',
            '<header><div><h1>' + title + '</h1><div class="sub">' + escapeXml((pubData.lab && pubData.lab.description) || 'Interactive Topology Viewer') + '</div></div>',
            '<div class="btns"><button onclick="zoom(0.15)">+</button><button onclick="zoom(-0.15)">−</button><button onclick="resetZoom()">Reset</button><a class="primary" href="./' + escapeXml(slug) + '.unl" download>Download .unl</a></div></header>',
            '<main><div id="stage">' + svgStr + '</div>',
            '<aside id="panel"><h2>Click a router</h2><p style="font-size:12px;color:#94a3b8;">Select any device on the diagram to inspect its interfaces, loopbacks, IP addresses, and copyable CLI config.</p><div id="links-summary"></div></aside></main>',
            '<script>var DATA=' + jsonSafe + ';var scale=1;',
            'function zoom(d){scale=Math.max(0.4,Math.min(2.5,scale+d));document.querySelector("#stage svg").style.transform="scale("+scale+")";}',
            'function resetZoom(){scale=1;document.querySelector("#stage svg").style.transform="scale(1)";}',
            'function copyText(txt,btn){navigator.clipboard.writeText(txt).then(function(){var old=btn.textContent;btn.textContent="Copied!";setTimeout(function(){btn.textContent=old;},1200);});}',
            'var lHtml="<table><thead><tr><th>Link</th><th>Subnet</th></tr></thead><tbody>";',
            '(DATA.topology.links||[]).forEach(function(l){lHtml+="<tr><td>"+l.source+" "+l.source_interface+" ↔ "+l.destination+" "+l.destination_interface+"</td><td>"+(l.subnet||"—")+"</td></tr>";});',
            'lHtml+="</tbody></table>";document.getElementById("links-summary").innerHTML="<h2>Links</h2>"+lHtml;',
            'document.querySelectorAll(".eve-svg-node").forEach(function(el){el.addEventListener("click",function(){',
            'var nid=el.getAttribute("data-node-id");var n=(DATA.topology.nodes||[]).filter(function(x){return String(x.id)===String(nid);})[0];if(!n)return;',
            'var h="<h2>"+n.name+" <span class=\\"chip\\">"+n.template+"</span></h2>";',
            'if(n.interfaces&&n.interfaces.length){h+="<table><thead><tr><th>Intf</th><th>IP</th><th>Peer</th></tr></thead><tbody>";n.interfaces.forEach(function(i){h+="<tr><td>"+i.iface+"</td><td>"+i.ip+"/"+i.prefix+"</td><td>"+i.peer+"</td></tr>";});h+="</tbody></table>";}',
            'if(n.notes){h+="<h2>Loopbacks / LANs</h2><pre>"+n.notes+"</pre>";}',
            'var cfgKey=Object.keys(DATA.configs).filter(function(k){return k.indexOf(n.name.toLowerCase())===0;})[0];',
            'var cfg=cfgKey?DATA.configs[cfgKey]:"";',
            'if(cfg){h+="<h2>CLI Config <button style=\\"float:right;font-size:11px;\\" onclick=\\"copyText(DATA.configs[\'"+cfgKey+"\'],this)\\">Copy</button></h2><pre>"+cfg.replace(/</g,"&lt;")+"</pre>";}',
            'document.getElementById("panel").innerHTML=h;',
            '});});',
            '</script></body></html>'
        ].join('\n');
    }

    // Export pure helpers for Node.js tests
    var pureApi = {
        normalizePlan: normalizePlan,
        clampFontSize: clampFontSize,
        ipToInt: ipToInt,
        intToIp: intToIp,
        parseCidr: parseCidr,
        defaultHostEndpoints: defaultHostEndpoints,
        resolveEndpointIp: resolveEndpointIp,
        shortIpLabel: shortIpLabel,
        naturalCompare: naturalCompare,
        getOrderedEndpoints: getOrderedEndpoints,
        suggestRouterPairSubnet: suggestRouterPairSubnet,
        suggestSequentialSubnet: suggestSequentialSubnet,
        makeLinkKey: makeLinkKey,
        pruneIpPlan: pruneIpPlan,
        classifyNodeRole: classifyNodeRole,
        isLanLink: isLanLink,
        computeLanAssignments: computeLanAssignments,
        computeAutoPillLocations: computeAutoPillLocations,
        getNodeLoopbacks: getNodeLoopbacks,
        formatNodeLoopbacksText: formatNodeLoopbacksText,
        makeQuickLoopbacks: makeQuickLoopbacks,
        generateNodeCliConfig: generateNodeCliConfig,
        generateTopologySvg: generateTopologySvg,
        generateReadme: generateReadme,
        generateInteractiveHtml: generateInteractiveHtml,
        buildTopologyJsonObject: buildTopologyJsonObject,
        slugify: slugify,
        utf8ToBase64: utf8ToBase64
    };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = pureApi;
    }

    if (typeof window === 'undefined' || typeof window.jQuery === 'undefined') {
        root.EveStudio = pureApi;
        return;
    }

    // ---------------------------------------------------------------------
    // Browser UI Integration (EVE-NG Default Theme)
    // ---------------------------------------------------------------------
    var $ = window.jQuery;
    var state = {
        labPath: '',
        nodes: {},
        networks: {},
        topology: [],
        labinfo: {},
        plan: normalizePlan(null),
        connByKey: {}
    };

    function getLabPath() {
        return $('#lab-viewport').attr('data-path') || state.labPath || '';
    }

    function canEditTopology() {
        return (typeof window.ROLE === 'undefined' || window.ROLE !== 'user') &&
            (typeof window.LOCK === 'undefined' || window.LOCK != 1);
    }

    function notify(level, msg) {
        if (typeof window.addMessage === 'function') {
            window.addMessage(level, msg);
        } else {
            console.log('[EVE Studio ' + level + ']', msg);
        }
    }

    function copyToClipboard(text, $btn) {
        function done() {
            if ($btn && $btn.length) {
                var orig = $btn.text();
                $btn.text('Copied!');
                setTimeout(function () { $btn.text(orig); }, 1300);
            }
            notify('success', 'Copied to clipboard.');
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(done, function () {
                fallbackCopy(text);
                done();
            });
        } else {
            fallbackCopy(text);
            done();
        }
    }

    function fallbackCopy(text) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        document.body.removeChild(ta);
    }

    function bindTabs($modal) {
        $modal.find('.eve-tabs button').on('click', function () {
            var target = $(this).attr('data-tab');
            $modal.find('.eve-tabs li').removeClass('active');
            $(this).closest('li').addClass('active');
            $modal.find('.eve-tab-pane').removeClass('active');
            $modal.find('#' + target).addClass('active');
            $modal.trigger('eve:tabChanged', [target]);
        });
    }

    function studioApiUrl(action, labPath) {
        return '/studio_api.php?action=' + encodeURIComponent(action) + '&lab=' + encodeURIComponent(labPath || '');
    }

    function fetchIpPlan(labPath) {
        return $.ajax({
            cache: false,
            type: 'GET',
            url: studioApiUrl('ipplan', labPath),
            dataType: 'json'
        }).then(function (resp) {
            return (resp && resp.status === 'success') ? normalizePlan(resp.data) : normalizePlan(null);
        }, function () {
            return normalizePlan(null);
        });
    }

    function saveIpPlan(plan) {
        var labPath = getLabPath();
        if (!labPath) return $.Deferred().reject('No lab open');
        state.plan = (state.nodes && Object.keys(state.nodes).length > 0)
            ? pruneIpPlan(plan, state.topology, state.nodes)
            : normalizePlan(plan);
        return $.ajax({
            cache: false,
            type: 'PUT',
            url: studioApiUrl('ipplan', labPath),
            dataType: 'json',
            contentType: 'application/json',
            data: JSON.stringify(state.plan)
        }).then(function (resp) {
            if (resp && resp.status === 'success') {
                applyOverlays();
                return resp.data;
            }
            return $.Deferred().reject((resp && resp.message) || 'Failed to save IP plan');
        });
    }

    function fetchPublishData() {
        var labPath = getLabPath();
        return $.ajax({
            cache: false,
            type: 'GET',
            url: studioApiUrl('publish-data', labPath),
            dataType: 'json'
        }).then(function (resp) {
            return (resp && resp.status === 'success')
                ? resp.data
                : $.Deferred().reject((resp && resp.message) || 'Failed to load publish data');
        });
    }

    function applyStyleClasses() {
        if (state.plan.style.darkPill) {
            $('body').addClass('eve-style-darkpill');
        } else {
            $('body').removeClass('eve-style-darkpill');
        }
        var vp = document.getElementById('lab-viewport');
        if (vp) {
            vp.style.setProperty('--eve-label-size', clampFontSize(state.plan.style.fontSize) + 'px');
        }
    }

    function getElementCenter($el) {
        if (!$el || !$el.length) return null;
        var pos = $el.position();
        if (!pos) return null;
        return {
            x: pos.left + ($el.outerWidth() / 2),
            y: pos.top + ($el.outerHeight() / 2)
        };
    }

    function getCanvasZoom() {
        try {
            if ($('#zoomslide').length && typeof $('#zoomslide').slider === 'function') {
                var v = $('#zoomslide').slider('value');
                if (typeof v === 'number' && v > 0) return v / 100;
            }
        } catch (e) {}
        return 1;
    }

    function applyPillTransform($inner, deg, dx, dy) {
        if (!$inner || !$inner.length) return;
        dx = (typeof dx === 'number' && isFinite(dx)) ? dx : 0;
        dy = (typeof dy === 'number' && isFinite(dy)) ? dy : 0;
        var parts = [];
        if (dx !== 0 || dy !== 0) {
            parts.push('translate(' + dx + 'px, ' + dy + 'px)');
        }
        if (state.plan.style.rotatePills && deg !== undefined && deg !== null) {
            parts.push('rotate(' + deg.toFixed(1) + 'deg)');
        }
        $inner.css('transform', parts.join(' '));
    }

    function updatePillRotations() {
        if (!window.lab_topology || !window.lab_topology.getAllConnections) return;
        var rotate = !!state.plan.style.rotatePills;
        window.lab_topology.getAllConnections().forEach(function (conn) {
            var ov = conn.getOverlay && conn.getOverlay('eveSubnetOverlay');
            if (!ov) return;
            var el = ov.getElement && ov.getElement();
            if (!el) return;
            el.style.zIndex = '1030';
            var $inner = $(el).find('.eve-subnet-pill-inner');
            if (!$inner.length) return;
            var key = conn._eveLink ? makeLinkKey(conn._eveLink) : '';
            var cfg = (key && state.plan.links && state.plan.links[key]) || {};
            var dx = (typeof cfg.dx === 'number' && isFinite(cfg.dx)) ? cfg.dx : 0;
            var dy = (typeof cfg.dy === 'number' && isFinite(cfg.dy)) ? cfg.dy : 0;
            if (!rotate) {
                applyPillTransform($inner, null, dx, dy);
                return;
            }
            var c1 = getElementCenter($(conn.source));
            var c2 = getElementCenter($(conn.target));
            if (!c1 || !c2) {
                applyPillTransform($inner, null, dx, dy);
                return;
            }
            var deg = normalizeAngleDeg(Math.atan2(c2.y - c1.y, c2.x - c1.x) * 180 / Math.PI);
            applyPillTransform($inner, deg, dx, dy);
        });
    }

    function updateInterfaceOverlayHostIps(conn, link, cfg) {
        var overlays = conn.getOverlays ? conn.getOverlays() : {};
        Object.keys(overlays).forEach(function (oid) {
            if (oid === 'eveSubnetOverlay') return;
            var ov = overlays[oid];
            if (!ov || typeof ov.setLabel !== 'function') return;
            var loc = ov.getLocation ? ov.getLocation() : -1;
            var isSrc = Math.abs(loc - 0.15) < 0.08;
            var isDst = Math.abs(loc - 0.85) < 0.08;
            if (!isSrc && !isDst) return;
            var baseName = isSrc ? (link.source_label || '') : (link.destination_label || '');
            if (!baseName) return;
            if (cfg && cfg.subnet && state.plan.style.showHostIps) {
                var rawEnd = isSrc ? cfg.a : cfg.b;
                var shortTxt = (rawEnd && String(rawEnd).trim() !== '') ? shortIpLabel(resolveEndpointIp(cfg.subnet, rawEnd), rawEnd) : '';
                if (shortTxt) {
                    ov.setLabel(escapeXml(baseName) + ' <span class="eve-host-ip">' + escapeXml(shortTxt) + '</span>');
                } else {
                    ov.setLabel(escapeXml(baseName));
                }
            } else {
                ov.setLabel(escapeXml(baseName));
            }
            var el = ov.getElement && ov.getElement();
            if (el) {
                el.style.zIndex = '1020';
                $(el).attr('title', 'Click to assign IP / subnet')
                    .off('click.eveStudio')
                    .on('click.eveStudio', function (e) {
                        e.stopPropagation();
                        e.preventDefault();
                        openQuickIpPopover(link, e.pageX, e.pageY);
                    });
            }
        });
    }

    function applyNodeNotes() {
        $('#lab-viewport .eve-node-notes').remove();
        if (!state.plan.style.showNodeNotes) return;
        Object.keys(state.plan.nodes || {}).forEach(function (nodeId) {
            var nCfg = state.plan.nodes[nodeId];
            var text = formatNodeLoopbacksText(nCfg);
            if (!text) return;
            var $nodeEl = $('#node' + nodeId);
            if (!$nodeEl.length) return;
            var posClass = 'pos-' + (nCfg.notesPos || 'left');
            var dx = (typeof nCfg.dx === 'number' && isFinite(nCfg.dx)) ? nCfg.dx : 0;
            var dy = (typeof nCfg.dy === 'number' && isFinite(nCfg.dy)) ? nCfg.dy : 0;
            var $note = $('<div class="eve-node-notes ' + posClass + '" title="Click to edit · Drag to move"></div>');
            $note.attr('data-node-id', nodeId).text(text);
            $note[0].style.setProperty('--eve-note-dx', dx + 'px');
            $note[0].style.setProperty('--eve-note-dy', dy + 'px');
            $note.on('mousedown', function (e) {
                if (e.button !== 0) return;
                e.stopPropagation();
                e.preventDefault();
                var startX = e.clientX;
                var startY = e.clientY;
                var zoom = getCanvasZoom();
                var origDx = (typeof nCfg.dx === 'number' && isFinite(nCfg.dx)) ? nCfg.dx : 0;
                var origDy = (typeof nCfg.dy === 'number' && isFinite(nCfg.dy)) ? nCfg.dy : 0;
                var curDx = origDx, curDy = origDy, moved = false;

                $(document).on('mousemove.eveNoteDrag', function (me) {
                    var dist = Math.hypot(me.clientX - startX, me.clientY - startY);
                    if (!moved && dist >= 5) {
                        moved = true;
                        $note.addClass('eve-dragging');
                    }
                    if (moved) {
                        curDx = Math.round(origDx + (me.clientX - startX) / zoom);
                        curDy = Math.round(origDy + (me.clientY - startY) / zoom);
                        $note[0].style.setProperty('--eve-note-dx', curDx + 'px');
                        $note[0].style.setProperty('--eve-note-dy', curDy + 'px');
                    }
                }).on('mouseup.eveNoteDrag', function () {
                    $(document).off('.eveNoteDrag');
                    $note.removeClass('eve-dragging');
                    if (!moved) {
                        openNodeNotesModal(nodeId);
                    } else {
                        if (!state.plan.nodes[nodeId]) state.plan.nodes[nodeId] = {};
                        state.plan.nodes[nodeId].dx = curDx;
                        state.plan.nodes[nodeId].dy = curDy;
                        saveIpPlan(state.plan).fail(function (msg) {
                            notify('danger', String(msg));
                        });
                    }
                });
            });
            $nodeEl.append($note);
        });
    }

    function applyOverlays() {
        applyStyleClasses();
        state.connByKey = {};
        if (!window.lab_topology || !window.lab_topology.getAllConnections) return;

        var editable = canEditTopology();
        var lanMode = state.plan.style.lanAutoMode || 'private-lan';
        var skipLan = (lanMode === 'skip');
        var conns = window.lab_topology.getAllConnections();
        var segments = [];

        conns.forEach(function (conn) {
            var link = conn._eveLink;
            if (!link) return;
            var key = makeLinkKey(link);
            state.connByKey[key] = conn;
            var c1 = getElementCenter($(conn.source));
            var c2 = getElementCenter($(conn.target));
            var cfg = (state.plan.links && state.plan.links[key]) || null;
            var hideEmpty = skipLan && isLanLink(link, state.nodes, state.plan.nodes);
            var showPill = (cfg && cfg.subnet && !cfg.hidePill && state.plan.style.showSubnets) || ((!cfg || !cfg.subnet) && state.plan.style.showEmptyHints && editable && !hideEmpty);
            if (c1 && c2 && showPill) {
                segments.push({ key: key, p1: c1, p2: c2 });
            }
        });

        var pillLocs = computeAutoPillLocations(segments, state.plan.links, state.plan.style.fontSize);

        conns.forEach(function (conn) {
            var link = conn._eveLink;
            if (!link) return;
            var key = makeLinkKey(link);
            var cfg = (state.plan.links && state.plan.links[key]) || null;
            var loc = pillLocs[key] !== undefined ? pillLocs[key] : 0.5;
            var hideEmpty = skipLan && isLanLink(link, state.nodes, state.plan.nodes);

            try { conn.removeOverlay('eveSubnetOverlay'); } catch (e) {}

            var overlayLabel = '';
            if (cfg && cfg.subnet && !cfg.hidePill && state.plan.style.showSubnets) {
                overlayLabel = '<span class="eve-subnet-pill-inner">' + escapeXml(cfg.subnet) + '</span>';
            } else if ((!cfg || !cfg.subnet) && state.plan.style.showEmptyHints && editable && !hideEmpty) {
                overlayLabel = '<span class="eve-subnet-pill-inner eve-empty-pill">+ IP</span>';
            }

            if (overlayLabel) {
                var ov = conn.addOverlay(['Label', {
                    id: 'eveSubnetOverlay',
                    location: loc,
                    label: overlayLabel,
                    cssClass: 'eve-subnet-overlay'
                }]);
                if (ov && ov.getElement && ov.getElement()) {
                    var el = ov.getElement();
                    el.style.zIndex = '1030';
                    $(el).attr('title', 'Click to edit · Drag to move')
                        .off('mousedown.evePill')
                        .on('mousedown.evePill', function (e) {
                            if (e.button !== 0) return;
                            e.stopPropagation();
                            e.preventDefault();
                            var startX = e.clientX;
                            var startY = e.clientY;
                            var zoom = getCanvasZoom();
                            var curCfg = (state.plan.links && state.plan.links[key]) || {};
                            var origDx = (typeof curCfg.dx === 'number' && isFinite(curCfg.dx)) ? curCfg.dx : 0;
                            var origDy = (typeof curCfg.dy === 'number' && isFinite(curCfg.dy)) ? curCfg.dy : 0;
                            var curDx = origDx, curDy = origDy, moved = false;
                            var $inner = $(el).find('.eve-subnet-pill-inner');
                            var c1 = getElementCenter($(conn.source));
                            var c2 = getElementCenter($(conn.target));
                            var deg = (c1 && c2) ? normalizeAngleDeg(Math.atan2(c2.y - c1.y, c2.x - c1.x) * 180 / Math.PI) : 0;

                            $(document).on('mousemove.evePillDrag', function (me) {
                                var dist = Math.hypot(me.clientX - startX, me.clientY - startY);
                                if (!moved && dist >= 5) {
                                    moved = true;
                                    $(el).addClass('eve-dragging');
                                }
                                if (moved) {
                                    curDx = Math.round(origDx + (me.clientX - startX) / zoom);
                                    curDy = Math.round(origDy + (me.clientY - startY) / zoom);
                                    applyPillTransform($inner, deg, curDx, curDy);
                                }
                            }).on('mouseup.evePillDrag', function (ue) {
                                $(document).off('.evePillDrag');
                                $(el).removeClass('eve-dragging');
                                if (!moved) {
                                    openQuickIpPopover(link, ue.pageX, ue.pageY);
                                } else if (state.plan.links && state.plan.links[key] && state.plan.links[key].subnet) {
                                    state.plan.links[key].dx = curDx;
                                    state.plan.links[key].dy = curDy;
                                    saveIpPlan(state.plan).fail(function (msg) {
                                        notify('danger', String(msg));
                                    });
                                }
                            });
                        });
                }
            }

            updateInterfaceOverlayHostIps(conn, link, cfg);

            if (!conn._eveClickBound) {
                conn._eveClickBound = true;
                conn.bind('click', function (c, e) {
                    if (e && e.button === 2) return;
                    if (c._eveLink) {
                        openQuickIpPopover(c._eveLink, e ? e.pageX : 200, e ? e.pageY : 180);
                    }
                });
            }
        });

        updatePillRotations();
        applyNodeNotes();
        renderQuickBar();
    }

    function autoAssignAllEmpty() {
        var rCount = 0;
        var lanAssigned = 0;
        var skipped = 0;
        var seqIdx = 0;
        var lanMode = state.plan.style.lanAutoMode || 'private-lan';

        // 1. Transit Router-to-Router links (never 192.168.x.0/24)
        getSortedLinks(state.topology, state.nodes).forEach(function (row) {
            var key = makeLinkKey(row.link);
            if (state.plan.links && state.plan.links[key] && state.plan.links[key].subnet) {
                seqIdx++;
                return;
            }
            if (isLanLink(row.link, state.nodes, state.plan.nodes)) {
                if (lanMode === 'skip') skipped++;
                return;
            }
            var sug = suggestRouterPairSubnet(row.ord.left.name, row.ord.right.name, seqIdx);
            var entry = { subnet: sug.subnet };
            entry[row.ord.left.field] = sug.a;
            entry[row.ord.right.field] = sug.b;
            state.plan.links[key] = entry;
            rCount++;
            seqIdx++;
        });

        // 2. Shared Private LAN subnets (ONLY for LAN domains)
        var lanDomains = 0;
        var lanBase = state.plan.style.lanPrivateBase || '192.168';
        if (lanMode === 'private-lan') {
            var lanRes = computeLanAssignments(state.topology, state.nodes, state.plan.links, {
                lanPrivateBase: lanBase,
                planNodes: state.plan.nodes
            });
            lanDomains = lanRes.lanCount;
            Object.keys(lanRes.assignments).forEach(function (key) {
                if (state.plan.links && state.plan.links[key] && state.plan.links[key].subnet) return;
                state.plan.links[key] = lanRes.assignments[key];
                lanAssigned++;
            });
        }

        if (rCount === 0 && lanAssigned === 0) {
            notify('info', skipped > 0
                ? ('All router links already have subnets (skipped ' + skipped + ' LAN link(s)).')
                : 'All links already have subnets. Open IP Planner to edit or overwrite.');
            return;
        }
        saveIpPlan(state.plan).done(function () {
            var parts = [];
            if (rCount > 0) parts.push(rCount + ' transit link(s)');
            if (lanAssigned > 0) parts.push(lanDomains + ' shared private LAN(s) (' + formatLanBaseLabel(lanBase) + ')');
            if (skipped > 0) parts.push('skipped ' + skipped + ' LAN link(s)');
            notify('success', 'Auto-assigned ' + parts.join(' + ') + '.');
        }).fail(function (msg) {
            notify('danger', String(msg));
        });
    }

    function adjustFontSize(delta) {
        state.plan.style.fontSize = clampFontSize(state.plan.style.fontSize + delta);
        applyStyleClasses();
        applyOverlays();
        saveIpPlan(state.plan).fail(function (msg) {
            notify('danger', String(msg));
        });
    }

    function renderQuickBar() {
        $('.eve-quickbar').remove();
        if (!$('#lab-viewport').length) return;
        var isDarkTopo = (typeof $.cookie === 'function' && $.cookie('topo') === 'dark');
        var hintsOn = !!state.plan.style.showEmptyHints;
        var fs = clampFontSize(state.plan.style.fontSize);

        var $bar = $(
            '<div class="eve-quickbar' + (isDarkTopo ? ' eve-qb-dark' : '') + '">' +
                '<button type="button" class="eve-qb-primary eve-qb-autoip" title="Auto-assign Router-Pair /24 subnets to all unlabeled cables">Auto-IP</button>' +
                '<button type="button" class="eve-qb-hints' + (hintsOn ? ' eve-qb-active' : '') + '" title="Show or hide + IP placeholder pills">+ IP</button>' +
                '<span class="eve-qb-sep"></span>' +
                '<button type="button" class="eve-qb-fdec" title="Decrease IP label font size">A&minus;</button>' +
                '<span class="eve-qb-size">' + fs + 'px</span>' +
                '<button type="button" class="eve-qb-finc" title="Increase IP label font size">A+</button>' +
                '<span class="eve-qb-sep"></span>' +
                '<button type="button" class="eve-qb-planner" title="Open IP &amp; Subnet Planner">IP Planner</button>' +
                '<button type="button" class="eve-qb-publish" title="Export ZIP, push to GitHub, or embed on your website">Publish</button>' +
            '</div>'
        );
        $bar.find('.eve-qb-autoip').on('click', autoAssignAllEmpty);
        $bar.find('.eve-qb-hints').on('click', function () {
            state.plan.style.showEmptyHints = !state.plan.style.showEmptyHints;
            saveIpPlan(state.plan).fail(function () { applyOverlays(); });
        });
        $bar.find('.eve-qb-fdec').on('click', function () { adjustFontSize(-1); });
        $bar.find('.eve-qb-finc').on('click', function () { adjustFontSize(1); });
        $bar.find('.eve-qb-planner').on('click', openIpPlannerModal);
        $bar.find('.eve-qb-publish').on('click', openPublisherModal);
        $('body').append($bar);
    }

    // ---------------------------------------------------------------------
    // Draggable Quick Cable IP Popover
    // ---------------------------------------------------------------------
    function closePopover() {
        $('.eve-ip-popover').remove();
        $(document).off('.evePopDrag');
    }

    function openQuickIpPopover(link, pageX, pageY) {
        closePopover();
        var key = makeLinkKey(link);
        var existing = (state.plan.links && state.plan.links[key]) || {};
        var ord = getOrderedEndpoints(link, state.nodes);
        var leftVal = existing[ord.left.field] || '';
        var rightVal = existing[ord.right.field] || '';
        var hasManualPos = (typeof existing.pos === 'number' && isFinite(existing.pos));
        var initPosPct = hasManualPos ? Math.round(existing.pos * 100) : 50;

        var titleText = ord.left.name + (ord.left.iface ? ' ' + ord.left.iface : '') +
            ' \u2194 ' +
            ord.right.name + (ord.right.iface ? ' ' + ord.right.iface : '');

        var $pop = $(
            '<div class="eve-ip-popover">' +
                '<div class="eve-pop-header" title="Drag to move">' +
                    '<span class="eve-pop-title"><span class="eve-pop-grip">&#8942;&#8942;</span> ' + escapeXml(titleText) + '</span>' +
                    '<button type="button" class="eve-pop-close" title="Close">&times;</button>' +
                '</div>' +
                '<div class="eve-pop-body">' +
                    '<div class="eve-pop-row">' +
                        '<label>Subnet (CIDR)</label>' +
                        '<input type="text" class="eve-pop-subnet" placeholder="e.g. 13.1.1.0/24 or 100.1.1.0/30" value="' + escapeXml(existing.subnet || '') + '"/>' +
                        '<div class="eve-pop-meta"></div>' +
                        '<div class="eve-pop-presets">' +
                            '<button type="button" data-preset="/30">/30</button>' +
                            '<button type="button" data-preset="/24">/24</button>' +
                            '<button type="button" data-preset="rpair">Auto R-Pair</button>' +
                        '</div>' +
                    '</div>' +
                    '<div class="eve-pop-row eve-pop-endpoints">' +
                        '<div><label>' + escapeXml(ord.left.name) + (ord.left.iface ? ' (' + escapeXml(ord.left.iface) + ')' : '') + '</label><input type="text" class="eve-pop-left" placeholder=".1" value="' + escapeXml(leftVal) + '"/></div>' +
                        '<div style="flex:0 0 auto;"><button type="button" class="eve-btn-swap" title="Swap IPs">&#8644;</button></div>' +
                        '<div><label>' + escapeXml(ord.right.name) + (ord.right.iface ? ' (' + escapeXml(ord.right.iface) + ')' : '') + '</label><input type="text" class="eve-pop-right" placeholder=".2" value="' + escapeXml(rightVal) + '"/></div>' +
                    '</div>' +
                    '<div class="eve-pop-row" style="margin-bottom:0;">' +
                        '<label>Label Position on Cable</label>' +
                        '<div class="eve-pop-pos-row">' +
                            '<input type="range" class="eve-pop-pos" min="25" max="75" step="1" value="' + initPosPct + '"/>' +
                            '<span class="eve-pop-pos-val">' + (hasManualPos ? (initPosPct + '%') : 'Auto') + '</span>' +
                            '<button type="button" class="eve-btn-pos-auto">Auto</button>' +
                        '</div>' +
                        '<label style="display:flex;align-items:center;gap:6px;margin-top:8px;font-weight:500;cursor:pointer;">' +
                            '<input type="checkbox" class="eve-pop-hidepill"' + (existing.hidePill ? ' checked' : '') + '/> Hide cable pill (shared LAN)' +
                        '</label>' +
                    '</div>' +
                '</div>' +
                '<div class="eve-pop-actions">' +
                    '<button type="button" class="eve-btn-danger eve-pop-clear">Clear</button>' +
                    '<button type="button" class="eve-btn-primary eve-pop-save">Save</button>' +
                '</div>' +
            '</div>'
        );

        var left = Math.min(window.innerWidth - 355, Math.max(12, (pageX || 200) - 170));
        var top = Math.min(window.innerHeight - 330, Math.max(12, (pageY || 180) + 12));
        $pop.css({ left: left + 'px', top: top + 'px' });
        $('body').append($pop);

        // Smooth drag by header
        $pop.find('.eve-pop-header').on('mousedown', function (e) {
            if ($(e.target).closest('.eve-pop-close').length) return;
            e.preventDefault();
            var startX = e.clientX;
            var startY = e.clientY;
            var rect = $pop[0].getBoundingClientRect();
            var origLeft = rect.left;
            var origTop = rect.top;

            $(document).on('mousemove.evePopDrag', function (me) {
                var nx = Math.max(6, Math.min(window.innerWidth - rect.width - 6, origLeft + (me.clientX - startX)));
                var ny = Math.max(6, Math.min(window.innerHeight - rect.height - 6, origTop + (me.clientY - startY)));
                $pop.css({ left: nx + 'px', top: ny + 'px' });
            }).on('mouseup.evePopDrag', function () {
                $(document).off('.evePopDrag');
            });
        });

        var $subnet = $pop.find('.eve-pop-subnet');
        var $meta = $pop.find('.eve-pop-meta');
        var $left = $pop.find('.eve-pop-left');
        var $right = $pop.find('.eve-pop-right');
        var $pos = $pop.find('.eve-pop-pos');
        var $posVal = $pop.find('.eve-pop-pos-val');
        var manualPos = hasManualPos ? existing.pos : null;
        var resetOffset = false;

        function liveMoveOverlay(loc) {
            var conn = state.connByKey[key];
            if (!conn) return;
            var ov = conn.getOverlay && conn.getOverlay('eveSubnetOverlay');
            if (ov && typeof ov.setLocation === 'function') {
                ov.setLocation(loc);
                if (window.lab_topology && window.lab_topology.repaint) {
                    try { window.lab_topology.repaint(conn.source); } catch (e) {}
                }
                updatePillRotations();
            }
        }

        function refreshMeta() {
            var val = $subnet.val().trim();
            if (!val) {
                $meta.removeClass('error').text('Enter CIDR subnet to show pill on cable.');
                return;
            }
            var info = parseCidr(val);
            if (!info) {
                $meta.addClass('error').text('Invalid CIDR (use e.g. 10.1.1.0/30)');
                return;
            }
            $meta.removeClass('error').text('Mask ' + info.maskStr + ' · Hosts ' + info.firstHostStr + ' – ' + info.lastHostStr);
            if (!$left.val().trim() && !$right.val().trim()) {
                var ep = defaultHostEndpoints(info.cidr);
                $left.val(ep.aShort);
                $right.val(ep.bShort);
            }
        }
        refreshMeta();
        $subnet.on('input', refreshMeta).focus();

        $pos.on('input change', function () {
            var pct = parseInt($pos.val(), 10);
            manualPos = pct / 100;
            $posVal.text(pct + '%');
            liveMoveOverlay(manualPos);
        });
        $pop.find('.eve-btn-pos-auto').on('click', function () {
            manualPos = null;
            resetOffset = true;
            if (state.plan.links && state.plan.links[key]) {
                delete state.plan.links[key].dx;
                delete state.plan.links[key].dy;
            }
            $pos.val(50);
            $posVal.text('Auto');
            liveMoveOverlay(0.5);
        });

        $pop.find('input[type="text"]').on('keydown', function (ev) {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                $pop.find('.eve-pop-save').click();
            } else if (ev.key === 'Escape') {
                ev.preventDefault();
                closePopover();
            }
        });

        $pop.find('.eve-pop-close').on('click', closePopover);
        $pop.find('[data-preset]').on('click', function () {
            var preset = $(this).attr('data-preset');
            if (preset === 'rpair') {
                var sug = suggestRouterPairSubnet(ord.left.name, ord.right.name, 0);
                $subnet.val(sug.subnet);
                $left.val(sug.a);
                $right.val(sug.b);
            } else if (preset === '/30' || preset === '/24') {
                var pfx = preset === '/30' ? 30 : 24;
                $subnet.val(normalizeCidrForPrefix($subnet.val() || '10.1.1.0/' + pfx, pfx));
                var ep = defaultHostEndpoints($subnet.val());
                $left.val(ep.aShort);
                $right.val(ep.bShort);
            }
            refreshMeta();
        });
        $pop.find('.eve-btn-swap').on('click', function () {
            var tmp = $left.val();
            $left.val($right.val());
            $right.val(tmp);
        });
        $pop.find('.eve-pop-clear').on('click', function () {
            delete state.plan.links[key];
            saveIpPlan(state.plan).done(function () {
                closePopover();
                notify('success', 'Cable subnet cleared.');
            }).fail(function (msg) {
                notify('danger', String(msg));
            });
        });
        $pop.find('.eve-pop-save').on('click', function () {
            var sub = $subnet.val().trim();
            if (sub && !parseCidr(sub)) {
                $meta.addClass('error').text('Fix CIDR format before saving.');
                return;
            }
            if (!sub) {
                delete state.plan.links[key];
            } else {
                var info = parseCidr(sub);
                var ep = defaultHostEndpoints(info.cidr);
                var lVal = $left.val().trim();
                var rVal = $right.val().trim();
                var entry = { subnet: info.cidr };
                if (!lVal && !rVal) {
                    var lRole = ord.left.isNode ? classifyNodeRole(state.nodes[ord.left.id], state.plan.nodes && state.plan.nodes[ord.left.id]) : 'router';
                    var rRole = ord.right.isNode ? classifyNodeRole(state.nodes[ord.right.id], state.plan.nodes && state.plan.nodes[ord.right.id]) : 'router';
                    entry[ord.left.field] = (lRole === 'switch') ? '' : ep.aShort;
                    entry[ord.right.field] = (rRole === 'switch') ? '' : ep.bShort;
                } else {
                    entry[ord.left.field] = lVal;
                    entry[ord.right.field] = rVal;
                }
                if ($pop.find('.eve-pop-hidepill').is(':checked')) entry.hidePill = true;
                if (existing && existing.gateway) entry.gateway = existing.gateway;
                if (manualPos !== null) {
                    entry.pos = Math.round(manualPos * 100) / 100;
                }
                if (!resetOffset && existing) {
                    if (typeof existing.dx === 'number' && isFinite(existing.dx)) entry.dx = existing.dx;
                    if (typeof existing.dy === 'number' && isFinite(existing.dy)) entry.dy = existing.dy;
                }
                state.plan.links[key] = entry;
            }
            saveIpPlan(state.plan).done(function () {
                closePopover();
                notify('success', 'Cable IP plan saved.');
            }).fail(function (msg) {
                notify('danger', String(msg));
            });
        });
    }

    // ---------------------------------------------------------------------
    // Structured Per-Device Loopbacks / LANs Editor Modal
    // ---------------------------------------------------------------------
    function buildOsOptions(selected) {
        var list = [
            ['ios', 'Cisco IOS / IOL'],
            ['iosxe', 'Cisco IOS-XE / CSR'],
            ['iosxr', 'Cisco IOS-XR'],
            ['nxos', 'Cisco NX-OS'],
            ['eos', 'Arista EOS'],
            ['junos', 'Juniper JunOS'],
            ['vyos', 'VyOS'],
            ['mikrotik', 'MikroTik RouterOS'],
            ['vpcs', 'VPCS'],
            ['linux', 'Linux (iproute2)']
        ];
        return list.map(function (it) {
            return '<option value="' + it[0] + '"' + (selected === it[0] ? ' selected' : '') + '>' + it[1] + '</option>';
        }).join('');
    }

    function openNodeNotesModal(nodeId) {
        var node = state.nodes[nodeId];
        if (!node) return;
        var existing = (state.plan.nodes && state.plan.nodes[String(nodeId)]) || {};
        var loopbacks = getNodeLoopbacks(existing).slice();
        var osVal = existing.os || guessNodeOs(node);
        var posVal = existing.notesPos || 'left';
        $('.eve-studio-notes-modal').remove();

        var $m = $(
            '<div class="modal fade eve-studio-modal eve-studio-notes-modal" tabindex="-1" role="dialog">' +
                '<div class="modal-dialog" style="max-width:560px;"><div class="modal-content">' +
                    '<div class="modal-header">' +
                        '<h4 class="modal-title">' + escapeXml(node.name) + ' — Loopbacks / LAN Subnets</h4>' +
                        '<button type="button" class="close" data-dismiss="modal">&times;</button>' +
                    '</div>' +
                    '<div class="modal-body" style="padding-top:16px !important;">' +
                        '<div class="table-responsive" style="margin-bottom:10px;">' +
                            '<table><thead><tr><th style="width:145px;">Interface</th><th>Subnet / IP (CIDR)</th><th style="width:52px;"></th></tr></thead>' +
                            '<tbody class="eve-lb-tbody"></tbody></table>' +
                        '</div>' +
                        '<div class="eve-lb-addrow" style="margin-bottom:10px;">' +
                            '<input type="text" class="form-control eve-mono eve-lb-new-name" placeholder="Loopback0" style="width:140px;"/>' +
                            '<input type="text" class="form-control eve-mono eve-lb-new-cidr" placeholder="e.g. 10.1.1.0/24 or 1.1.1.1/32" style="flex:1;min-width:180px;"/>' +
                            '<button type="button" class="btn btn-default eve-lb-add-btn">+ Add</button>' +
                        '</div>' +
                        '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:14px;">' +
                            '<button type="button" class="btn btn-default btn-sm eve-lb-quick-3">Quick Add 3x /24</button>' +
                            '<button type="button" class="btn btn-default btn-sm eve-lb-quick-rid">+ Add /32 Router-ID</button>' +
                        '</div>' +
                        '<div class="row">' +
                            '<div class="col-xs-6 form-group">' +
                                '<label>Label Position</label>' +
                                '<select class="form-control eve-nn-pos">' +
                                    '<option value="left"' + (posVal === 'left' ? ' selected' : '') + '>Left of Node</option>' +
                                    '<option value="right"' + (posVal === 'right' ? ' selected' : '') + '>Right of Node</option>' +
                                    '<option value="top"' + (posVal === 'top' ? ' selected' : '') + '>Above Node</option>' +
                                    '<option value="bottom"' + (posVal === 'bottom' ? ' selected' : '') + '>Below Node</option>' +
                                '</select>' +
                            '</div>' +
                            '<div class="col-xs-6 form-group">' +
                                '<label>CLI Config OS</label>' +
                                '<select class="form-control eve-nn-os">' + buildOsOptions(osVal) + '</select>' +
                            '</div>' +
                        '</div>' +
                    '</div>' +
                    '<div class="modal-footer">' +
                        '<button type="button" class="btn btn-default" data-dismiss="modal">Cancel</button>' +
                        '<button type="button" class="btn eve-btn-primary eve-nn-save">Save</button>' +
                    '</div>' +
                '</div></div>' +
            '</div>'
        );

        function nextLoName() {
            var used = {};
            loopbacks.forEach(function (lb) { used[lb.name.toLowerCase()] = true; });
            for (var i = 0; i < 100; i++) {
                if (!used['loopback' + i]) return 'Loopback' + i;
            }
            return 'Loopback' + loopbacks.length;
        }

        function renderRows() {
            var $tb = $m.find('.eve-lb-tbody').empty();
            if (!loopbacks.length) {
                $tb.append('<tr><td colspan="3" style="text-align:center;color:#6b7280;padding:12px;">No loopbacks yet. Add one below or use Quick Add.</td></tr>');
            } else {
                loopbacks.forEach(function (lb, idx) {
                    var $tr = $(
                        '<tr>' +
                            '<td><input type="text" class="form-control eve-mono eve-lb-edit-name" value="' + escapeXml(lb.name) + '"/></td>' +
                            '<td><input type="text" class="form-control eve-mono eve-lb-edit-cidr" value="' + escapeXml(lb.cidr) + '"/></td>' +
                            '<td style="text-align:center;"><button type="button" class="btn btn-link eve-lb-del" style="color:#dc2626;font-weight:700;padding:2px 6px;" title="Remove">&times;</button></td>' +
                        '</tr>'
                    );
                    $tr.find('.eve-lb-edit-name').on('change', function () { loopbacks[idx].name = $(this).val().trim(); });
                    $tr.find('.eve-lb-edit-cidr').on('change', function () { loopbacks[idx].cidr = $(this).val().trim(); });
                    $tr.find('.eve-lb-del').on('click', function () {
                        loopbacks.splice(idx, 1);
                        renderRows();
                    });
                    $tb.append($tr);
                });
            }
            $m.find('.eve-lb-new-name').attr('placeholder', nextLoName());
        }

        function addPending() {
            var cidr = $m.find('.eve-lb-new-cidr').val().trim();
            if (!cidr) return;
            var name = $m.find('.eve-lb-new-name').val().trim() || nextLoName();
            loopbacks.push({ name: name, cidr: cidr });
            $m.find('.eve-lb-new-name').val('');
            $m.find('.eve-lb-new-cidr').val('').focus();
            renderRows();
        }

        $m.find('.eve-lb-add-btn').on('click', addPending);
        $m.find('.eve-lb-new-name, .eve-lb-new-cidr').on('keydown', function (ev) {
            if (ev.key === 'Enter') { ev.preventDefault(); addPending(); }
        });
        $m.find('.eve-lb-quick-3').on('click', function () {
            makeQuickLoopbacks(node.name, '3x24').forEach(function (lb) {
                if (!loopbacks.some(function (x) { return x.cidr === lb.cidr; })) loopbacks.push(lb);
            });
            renderRows();
        });
        $m.find('.eve-lb-quick-rid').on('click', function () {
            makeQuickLoopbacks(node.name, 'rid').forEach(function (lb) {
                if (!loopbacks.some(function (x) { return x.cidr === lb.cidr; })) loopbacks.push(lb);
            });
            renderRows();
        });

        $('body').append($m);
        renderRows();
        $m.modal('show');
        $m.find('.eve-nn-save').on('click', function () {
            var clean = loopbacks.filter(function (lb) { return lb.cidr && lb.cidr.trim() !== ''; });
            var newPos = $m.find('.eve-nn-pos').val();
            var keepOffset = (newPos === (existing.notesPos || 'left'));
            var nextNodeCfg = {
                loopbacks: clean,
                notes: clean.map(function (lb) { return lb.cidr; }).join('\n'),
                notesPos: newPos,
                os: $m.find('.eve-nn-os').val()
            };
            if (keepOffset) {
                if (typeof existing.dx === 'number' && isFinite(existing.dx)) nextNodeCfg.dx = existing.dx;
                if (typeof existing.dy === 'number' && isFinite(existing.dy)) nextNodeCfg.dy = existing.dy;
            }
            state.plan.nodes[String(nodeId)] = nextNodeCfg;
            saveIpPlan(state.plan).done(function () {
                $m.modal('hide');
                notify('success', node.name + ' loopbacks saved.');
            }).fail(function (msg) {
                notify('danger', String(msg));
            });
        });
    }

    // ---------------------------------------------------------------------
    // Full IP Planner Modal (Clean, Simple, Native EVE-NG Look)
    // ---------------------------------------------------------------------
    function openIpPlannerModal() {
        $('.eve-studio-ip-modal').remove();
        var sortedLinks = getSortedLinks(state.topology, state.nodes);

        var linksRows = '';
        sortedLinks.forEach(function (row) {
            var key = makeLinkKey(row.link);
            var cfg = (state.plan.links && state.plan.links[key]) || {};
            var leftIp = cfg[row.ord.left.field] || '';
            var rightIp = cfg[row.ord.right.field] || '';
            var lanFlag = isLanLink(row.link, state.nodes, state.plan.nodes);
            var lanTag = lanFlag ? ' <span class="eve-lan-tag" title="Switch / Host / Cloud link">LAN</span>' : '';
            var sharedTag = cfg.hidePill ? ' <span class="eve-shared-tag" title="Shares subnet pill with the LAN gateway link">shared</span>' : '';
            linksRows +=
                '<tr data-link-key="' + escapeXml(key) + '"' +
                    ' data-is-lan="' + (lanFlag ? '1' : '0') + '"' +
                    ' data-left-field="' + row.ord.left.field + '"' +
                    ' data-right-field="' + row.ord.right.field + '"' +
                    ' data-left-name="' + escapeXml(row.ord.left.name) + '"' +
                    ' data-right-name="' + escapeXml(row.ord.right.name) + '">' +
                    '<td style="width:34px;text-align:center;"><input type="checkbox" class="eve-chk-row"/></td>' +
                    '<td class="eve-cell-left" style="white-space:nowrap;"><strong>' + escapeXml(row.ord.left.name) + '</strong><span class="eve-badge">' + escapeXml(row.ord.left.iface || '-') + '</span>' + lanTag + sharedTag + '</td>' +
                    '<td><input type="text" class="form-control eve-mono eve-ip-left" value="' + escapeXml(leftIp) + '" placeholder=".1" style="width:88px;"/></td>' +
                    '<td><input type="text" class="form-control eve-mono eve-ip-subnet" value="' + escapeXml(cfg.subnet || '') + '" placeholder="13.1.1.0/24" style="width:162px;"/></td>' +
                    '<td style="white-space:nowrap;"><strong>' + escapeXml(row.ord.right.name) + '</strong><span class="eve-badge">' + escapeXml(row.ord.right.iface || '-') + '</span></td>' +
                    '<td><input type="text" class="form-control eve-mono eve-ip-right" value="' + escapeXml(rightIp) + '" placeholder=".2" style="width:88px;"/></td>' +
                    '<td style="width:40px;text-align:center;"><button type="button" class="eve-row-clear" title="Clear this link IP">&times;</button></td>' +
                '</tr>';
        });
        if (!linksRows) {
            linksRows = '<tr><td colspan="7" style="text-align:center;color:#6b7280;padding:20px;">No links found in this lab yet. Connect nodes first.</td></tr>';
        }

        var draftNodes = {};
        var nodeIds = Object.keys(state.nodes).sort(function (a, b) {
            return naturalCompare(state.nodes[a].name, state.nodes[b].name);
        });
        nodeIds.forEach(function (nid) {
            var nCfg = (state.plan.nodes && state.plan.nodes[String(nid)]) || {};
            draftNodes[nid] = {
                loopbacks: getNodeLoopbacks(nCfg).slice(),
                notesPos: nCfg.notesPos || 'left',
                os: nCfg.os || guessNodeOs(state.nodes[nid]),
                role: (nCfg.role === 'router' || nCfg.role === 'switch' || nCfg.role === 'host') ? nCfg.role : 'auto'
            };
        });

        var cliOpts = nodeIds.map(function (nid) {
            return '<option value="' + nid + '">' + escapeXml(state.nodes[nid].name) + '</option>';
        }).join('');

        var st = state.plan.style;
        var fs = clampFontSize(st.fontSize);
        var lanModeVal = st.lanAutoMode || 'private-lan';
        var lanBaseVal = st.lanPrivateBase || '192.168';

        var $m = $(
            '<div class="modal fade eve-studio-modal eve-studio-ip-modal" tabindex="-1" role="dialog">' +
                '<div class="modal-dialog"><div class="modal-content">' +
                    '<div class="modal-header">' +
                        '<h4 class="modal-title">IP &amp; Subnet Planner</h4>' +
                        '<button type="button" class="close" data-dismiss="modal">&times;</button>' +
                    '</div>' +
                    '<div class="modal-body">' +
                        '<ul class="eve-tabs">' +
                            '<li class="active"><button type="button" data-tab="eve-tab-links">Links &amp; Subnets</button></li>' +
                            '<li><button type="button" data-tab="eve-tab-nodes">Loopbacks</button></li>' +
                            '<li><button type="button" data-tab="eve-tab-auto">Auto-IP &amp; Display</button></li>' +
                            '<li><button type="button" data-tab="eve-tab-cli">CLI Config</button></li>' +
                        '</ul>' +

                        '<div class="eve-tab-pane active" id="eve-tab-links">' +
                            '<p>Edit or clear subnets below, or drag any subnet pill directly on the topology to reposition it. Changes are saved inside the lab <code>.unl</code> file.</p>' +
                            '<div class="eve-table-toolbar">' +
                                '<button type="button" class="btn btn-default btn-sm eve-bulk-clear-selected">Clear Selected</button>' +
                                '<button type="button" class="btn btn-default btn-sm eve-bulk-clear-lan">Clear LAN / Switch IPs</button>' +
                                '<button type="button" class="btn btn-default btn-sm eve-bulk-clear-all" style="color:#b91c1c;border-color:#fca5a5;">Clear All IPs</button>' +
                            '</div>' +
                            '<div class="table-responsive"><table><thead><tr><th style="width:34px;text-align:center;"><input type="checkbox" class="eve-chk-all" title="Select all"/></th><th>Device A</th><th>IP A</th><th>Subnet (CIDR)</th><th>Device B</th><th>IP B</th><th style="width:40px;"></th></tr></thead><tbody>' + linksRows + '</tbody></table></div>' +
                        '</div>' +

                        '<div class="eve-tab-pane" id="eve-tab-nodes">' +
                            '<p>Add loopback or LAN subnets to display next to each device and include in generated CLI configs. Override a device role if Auto-IP misclassifies an L3 switch or Linux router.</p>' +
                            '<div class="table-responsive"><table><thead><tr><th style="width:110px;">Device</th><th>Loopbacks / LAN Subnets</th><th style="width:154px;">Role</th><th style="width:112px;">Position</th><th style="width:160px;">OS</th></tr></thead><tbody class="eve-nodes-lb-body"></tbody></table></div>' +
                        '</div>' +

                        '<div class="eve-tab-pane" id="eve-tab-auto">' +
                            '<div class="eve-panel">' +
                                '<h5>Auto-Assign Link Subnets</h5>' +
                                '<div class="row">' +
                                    '<div class="col-sm-3 form-group">' +
                                        '<label>Transit Scheme (Router&ndash;Router)</label>' +
                                        '<select class="form-control eve-auto-scheme">' +
                                            '<option value="rpair">Router-Pair /24 (e.g. R1&ndash;R3 &rarr; 13.1.1.0/24)</option>' +
                                            '<option value="seq30">Sequential /30 (from Base CIDR)</option>' +
                                            '<option value="seq24">Sequential /24 (from Base CIDR)</option>' +
                                        '</select>' +
                                    '</div>' +
                                    '<div class="col-sm-3 form-group">' +
                                        '<label>LAN Networks (Switch / PC)</label>' +
                                        '<select class="form-control eve-st-lanmode">' +
                                            '<option value="private-lan"' + (lanModeVal === 'private-lan' ? ' selected' : '') + '>Shared Private LAN</option>' +
                                            '<option value="skip"' + (lanModeVal === 'skip' ? ' selected' : '') + '>Skip LAN / Switch Links</option>' +
                                        '</select>' +
                                    '</div>' +
                                    '<div class="col-sm-3 form-group">' +
                                        '<label>Private LAN Prefix</label>' +
                                        '<select class="form-control eve-mono eve-st-lanbase"' + (lanModeVal === 'skip' ? ' disabled' : '') + '>' +
                                            '<option value="192.168"' + (lanBaseVal === '192.168' ? ' selected' : '') + '>192.168.x.0/24</option>' +
                                            '<option value="10"' + (lanBaseVal === '10' ? ' selected' : '') + '>10.x.0.0/24</option>' +
                                            '<option value="172.16"' + (lanBaseVal === '172.16' ? ' selected' : '') + '>172.16.x.0/24</option>' +
                                        '</select>' +
                                    '</div>' +
                                    '<div class="col-sm-3 form-group">' +
                                        '<label>Base CIDR (for sequential)</label>' +
                                        '<input type="text" class="form-control eve-mono eve-auto-base" value="10.0.0.0/30"/>' +
                                    '</div>' +
                                '</div>' +
                                '<div style="margin-bottom:10px;">' +
                                    '<label style="font-weight:500;cursor:pointer;"><input type="checkbox" class="eve-auto-overwrite"/> Overwrite existing subnets</label>' +
                                '</div>' +
                                '<button type="button" class="btn eve-btn-primary eve-auto-apply">Auto-Fill Subnets</button>' +
                            '</div>' +
                            '<div class="eve-panel">' +
                                '<h5>Label Display</h5>' +
                                '<div style="margin-bottom:12px;display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end;">' +
                                    '<div>' +
                                        '<label style="display:block;">IP &amp; Port Label Font Size</label>' +
                                        '<div class="eve-font-controls">' +
                                            '<button type="button" class="btn btn-default btn-sm eve-fs-dec">A&minus;</button>' +
                                            '<input type="range" class="eve-fs-range" min="9" max="20" step="1" value="' + fs + '" style="width:160px;"/>' +
                                            '<button type="button" class="btn btn-default btn-sm eve-fs-inc">A+</button>' +
                                            '<span class="eve-mono eve-fs-val" style="min-width:38px;font-weight:700;">' + fs + 'px</span>' +
                                        '</div>' +
                                    '</div>' +
                                    '<div>' +
                                        '<button type="button" class="btn btn-default btn-sm eve-reset-offsets" style="height:36px;">Reset Dragged Positions</button>' +
                                    '</div>' +
                                '</div>' +
                                '<div class="eve-toggle-grid">' +
                                    '<label class="eve-toggle-item"><input type="checkbox" class="eve-st-darkpill"' + (st.darkPill ? ' checked' : '') + '/> Dark Pill + Green Port Badges</label>' +
                                    '<label class="eve-toggle-item"><input type="checkbox" class="eve-st-subnets"' + (st.showSubnets ? ' checked' : '') + '/> Show Subnet Pills on Cables</label>' +
                                    '<label class="eve-toggle-item"><input type="checkbox" class="eve-st-hostips"' + (st.showHostIps ? ' checked' : '') + '/> Show .1 / .2 Host IP Suffix</label>' +
                                    '<label class="eve-toggle-item"><input type="checkbox" class="eve-st-rotate"' + (st.rotatePills ? ' checked' : '') + '/> Rotate Pills Along Cables</label>' +
                                    '<label class="eve-toggle-item"><input type="checkbox" class="eve-st-notes"' + (st.showNodeNotes ? ' checked' : '') + '/> Show Node Loopback Labels</label>' +
                                    '<label class="eve-toggle-item"><input type="checkbox" class="eve-st-hints"' + (st.showEmptyHints ? ' checked' : '') + '/> Show + IP Hint on Unlabeled Links</label>' +
                                '</div>' +
                            '</div>' +
                        '</div>' +

                        '<div class="eve-tab-pane" id="eve-tab-cli">' +
                            '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px;">' +
                                '<select class="form-control eve-cli-select" style="width:200px;">' + cliOpts + '</select>' +
                                '<button type="button" class="btn eve-btn-primary eve-cli-copy-one">Copy Selected Router</button>' +
                                '<button type="button" class="btn btn-default eve-cli-copy-all">Copy All Routers</button>' +
                            '</div>' +
                            '<pre class="eve-code-box eve-cli-preview"></pre>' +
                        '</div>' +
                    '</div>' +
                    '<div class="modal-footer">' +
                        '<button type="button" class="btn btn-default" data-dismiss="modal">Close</button>' +
                        '<button type="button" class="btn eve-btn-primary eve-ip-save-all">Save All Changes</button>' +
                    '</div>' +
                '</div></div>' +
            '</div>'
        );

        function roleLabel(role) {
            if (role === 'switch') return 'L2 Switch';
            if (role === 'host') return 'Host';
            return 'Router';
        }

        function renderNodesLoopbacksTab() {
            var $tb = $m.find('.eve-nodes-lb-body').empty();
            nodeIds.forEach(function (nid) {
                var n = state.nodes[nid];
                var d = draftNodes[nid];
                var autoRole = classifyNodeRole(n);
                var $tr = $(
                    '<tr data-node-id="' + nid + '">' +
                        '<td><strong>' + escapeXml(n.name) + '</strong><br/><span style="font-size:11px;color:#6b7280;">' + escapeXml(n.template) + '</span></td>' +
                        '<td>' +
                            '<div class="eve-lb-chips"></div>' +
                            '<div class="eve-lb-addrow">' +
                                '<input type="text" class="form-control eve-mono eve-row-lb-cidr" placeholder="e.g. 10.1.1.0/24" style="width:165px;height:30px;"/>' +
                                '<button type="button" class="btn btn-default btn-sm eve-row-lb-add">+ Add</button>' +
                                '<button type="button" class="btn btn-default btn-sm eve-row-lb-3x">3x /24</button>' +
                                '<button type="button" class="btn btn-default btn-sm eve-row-lb-rid">/32 ID</button>' +
                            '</div>' +
                        '</td>' +
                        '<td><select class="form-control eve-nd-role" style="width:146px;">' +
                            '<option value="auto"' + (d.role === 'auto' ? ' selected' : '') + '>Auto (' + roleLabel(autoRole) + ')</option>' +
                            '<option value="router"' + (d.role === 'router' ? ' selected' : '') + '>Router</option>' +
                            '<option value="switch"' + (d.role === 'switch' ? ' selected' : '') + '>L2 Switch</option>' +
                            '<option value="host"' + (d.role === 'host' ? ' selected' : '') + '>Host / PC</option>' +
                        '</select></td>' +
                        '<td><select class="form-control eve-nd-pos" style="width:102px;">' +
                            '<option value="left"' + (d.notesPos === 'left' ? ' selected' : '') + '>Left</option>' +
                            '<option value="right"' + (d.notesPos === 'right' ? ' selected' : '') + '>Right</option>' +
                            '<option value="top"' + (d.notesPos === 'top' ? ' selected' : '') + '>Top</option>' +
                            '<option value="bottom"' + (d.notesPos === 'bottom' ? ' selected' : '') + '>Bottom</option>' +
                        '</select></td>' +
                        '<td><select class="form-control eve-nd-os" style="width:150px;">' + buildOsOptions(d.os) + '</select></td>' +
                    '</tr>'
                );

                var $chips = $tr.find('.eve-lb-chips');
                d.loopbacks.forEach(function (lb, idx) {
                    var $c = $('<span class="eve-lb-chip"><small>' + escapeXml(lb.name) + '</small> ' + escapeXml(lb.cidr) + ' <button type="button" title="Remove">&times;</button></span>');
                    $c.find('button').on('click', function () {
                        d.loopbacks.splice(idx, 1);
                        renderNodesLoopbacksTab();
                    });
                    $chips.append($c);
                });

                function addRowLb() {
                    var val = $tr.find('.eve-row-lb-cidr').val().trim();
                    if (!val) return;
                    d.loopbacks.push({ name: 'Loopback' + d.loopbacks.length, cidr: val });
                    renderNodesLoopbacksTab();
                }

                $tr.find('.eve-row-lb-add').on('click', addRowLb);
                $tr.find('.eve-row-lb-cidr').on('keydown', function (ev) {
                    if (ev.key === 'Enter') { ev.preventDefault(); addRowLb(); }
                });
                $tr.find('.eve-row-lb-3x').on('click', function () {
                    makeQuickLoopbacks(n.name, '3x24').forEach(function (lb) {
                        if (!d.loopbacks.some(function (x) { return x.cidr === lb.cidr; })) d.loopbacks.push(lb);
                    });
                    renderNodesLoopbacksTab();
                });
                $tr.find('.eve-row-lb-rid').on('click', function () {
                    makeQuickLoopbacks(n.name, 'rid').forEach(function (lb) {
                        if (!d.loopbacks.some(function (x) { return x.cidr === lb.cidr; })) d.loopbacks.push(lb);
                    });
                    renderNodesLoopbacksTab();
                });
                $tr.find('.eve-nd-role').on('change', function () { d.role = $(this).val(); });
                $tr.find('.eve-nd-pos').on('change', function () { d.notesPos = $(this).val(); });
                $tr.find('.eve-nd-os').on('change', function () { d.os = $(this).val(); });
                $tb.append($tr);
            });
        }

        function setModalFontSize(val) {
            var c = clampFontSize(val);
            $m.find('.eve-fs-range').val(c);
            $m.find('.eve-fs-val').text(c + 'px');
        }
        $m.find('.eve-fs-dec').on('click', function () { setModalFontSize(parseInt($m.find('.eve-fs-range').val(), 10) - 1); });
        $m.find('.eve-fs-inc').on('click', function () { setModalFontSize(parseInt($m.find('.eve-fs-range').val(), 10) + 1); });
        $m.find('.eve-fs-range').on('input change', function () { setModalFontSize($(this).val()); });
        $m.find('.eve-st-lanmode').on('change', function () {
            $m.find('.eve-st-lanbase').prop('disabled', $(this).val() === 'skip');
        });
        $m.find('.eve-reset-offsets').on('click', function () {
            var resetCount = 0;
            Object.keys(state.plan.links || {}).forEach(function (k) {
                var entry = state.plan.links[k];
                if (!entry) return;
                var had = (typeof entry.dx === 'number') || (typeof entry.dy === 'number') || (typeof entry.pos === 'number');
                delete entry.dx;
                delete entry.dy;
                delete entry.pos;
                if (had) resetCount++;
            });
            Object.keys(state.plan.nodes || {}).forEach(function (nid) {
                var entry = state.plan.nodes[nid];
                if (!entry) return;
                var had = (typeof entry.dx === 'number') || (typeof entry.dy === 'number');
                delete entry.dx;
                delete entry.dy;
                if (had) resetCount++;
            });
            applyOverlays();
            notify('info', resetCount > 0
                ? ('Reset ' + resetCount + ' moved label position(s). Click Save All Changes to persist.')
                : 'No moved labels to reset.');
        });

        function buildDraftPlanNodesMap() {
            var map = {};
            nodeIds.forEach(function (nid) {
                if (draftNodes[nid] && draftNodes[nid].role && draftNodes[nid].role !== 'auto') {
                    map[String(nid)] = { role: draftNodes[nid].role };
                }
            });
            return map;
        }

        function updateRowBadges($tr, isLan, isShared) {
            $tr.attr('data-is-lan', isLan ? '1' : '0');
            var $cell = $tr.find('.eve-cell-left');
            $cell.find('.eve-lan-tag, .eve-shared-tag').remove();
            if (isLan) {
                $cell.append(' <span class="eve-lan-tag" title="Switch / Host / Cloud link">LAN</span>');
            }
            if (isShared) {
                $cell.append(' <span class="eve-shared-tag" title="Shares subnet pill with the LAN gateway link">shared</span>');
            }
        }

        function collectDraftPlan() {
            var draft = cloneObj(state.plan);
            draft.links = {};
            $m.find('#eve-tab-links tr[data-link-key]').each(function () {
                var key = $(this).attr('data-link-key');
                var lf = $(this).attr('data-left-field');
                var rf = $(this).attr('data-right-field');
                var sub = $(this).find('.eve-ip-subnet').val().trim();
                var lval = $(this).find('.eve-ip-left').val().trim();
                var rval = $(this).find('.eve-ip-right').val().trim();
                if (sub) {
                    var info = parseCidr(sub);
                    var normalized = info ? info.cidr : sub;
                    var entry = { subnet: normalized };
                    entry[lf] = lval;
                    entry[rf] = rval;
                    var oldLink = state.plan.links[key];
                    if (oldLink) {
                        if (typeof oldLink.pos === 'number') entry.pos = oldLink.pos;
                        if (typeof oldLink.dx === 'number') entry.dx = oldLink.dx;
                        if (typeof oldLink.dy === 'number') entry.dy = oldLink.dy;
                        if (oldLink.hidePill) entry.hidePill = true;
                        if (oldLink.gateway) entry.gateway = oldLink.gateway;
                    }
                    draft.links[key] = entry;
                }
            });
            draft.nodes = {};
            nodeIds.forEach(function (nid) {
                var d = draftNodes[nid];
                var clean = d.loopbacks.filter(function (lb) { return lb.cidr && lb.cidr.trim() !== ''; });
                var oldNode = (state.plan.nodes && state.plan.nodes[nid]) || {};
                var nodeObj = {
                    loopbacks: clean,
                    notes: clean.map(function (lb) { return lb.cidr; }).join('\n'),
                    notesPos: d.notesPos,
                    os: d.os
                };
                if (d.role && d.role !== 'auto') nodeObj.role = d.role;
                if (d.notesPos === (oldNode.notesPos || 'left')) {
                    if (typeof oldNode.dx === 'number' && isFinite(oldNode.dx)) nodeObj.dx = oldNode.dx;
                    if (typeof oldNode.dy === 'number' && isFinite(oldNode.dy)) nodeObj.dy = oldNode.dy;
                }
                draft.nodes[nid] = nodeObj;
            });
            draft.style = {
                darkPill: $m.find('.eve-st-darkpill').is(':checked'),
                showSubnets: $m.find('.eve-st-subnets').is(':checked'),
                showHostIps: $m.find('.eve-st-hostips').is(':checked'),
                rotatePills: $m.find('.eve-st-rotate').is(':checked'),
                showNodeNotes: $m.find('.eve-st-notes').is(':checked'),
                showEmptyHints: $m.find('.eve-st-hints').is(':checked'),
                lanAutoMode: $m.find('.eve-st-lanmode').val() || 'private-lan',
                lanPrivateBase: $m.find('.eve-st-lanbase').val() || '192.168',
                skipLanAutoIp: ($m.find('.eve-st-lanmode').val() === 'skip'),
                fontSize: clampFontSize($m.find('.eve-fs-range').val())
            };
            return draft;
        }

        function refreshCliPreview() {
            var draft = collectDraftPlan();
            var nid = $m.find('.eve-cli-select').val();
            $m.find('.eve-cli-preview').text(nid ? generateNodeCliConfig(nid, state.nodes, state.topology, draft) : 'No devices in lab.');
        }

        bindTabs($m);
        renderNodesLoopbacksTab();
        $('body').append($m);
        $m.modal('show');

        $m.on('eve:tabChanged', function (e, tabId) {
            if (tabId === 'eve-tab-cli') refreshCliPreview();
        });
        $m.find('.eve-cli-select').on('change', refreshCliPreview);
        $m.find('.eve-cli-copy-one').on('click', function () {
            copyToClipboard($m.find('.eve-cli-preview').text(), $(this));
        });
        $m.find('.eve-cli-copy-all').on('click', function () {
            var draft = collectDraftPlan();
            var all = nodeIds.map(function (nid) {
                return '! === ' + state.nodes[nid].name + ' ===\n' + generateNodeCliConfig(nid, state.nodes, state.topology, draft);
            }).join('\n\n');
            copyToClipboard(all, $(this));
        });

        $m.find('.eve-chk-all').on('change', function () {
            $m.find('.eve-chk-row').prop('checked', $(this).is(':checked'));
        });
        $m.on('click', '.eve-row-clear', function () {
            var $tr = $(this).closest('tr');
            $tr.find('.eve-ip-subnet, .eve-ip-left, .eve-ip-right').val('');
            $tr.find('.eve-chk-row').prop('checked', false);
        });
        $m.find('.eve-bulk-clear-selected').on('click', function () {
            var cleared = 0;
            $m.find('#eve-tab-links tr[data-link-key]').each(function () {
                var $chk = $(this).find('.eve-chk-row');
                if ($chk.is(':checked')) {
                    $(this).find('.eve-ip-subnet, .eve-ip-left, .eve-ip-right').val('');
                    $chk.prop('checked', false);
                    cleared++;
                }
            });
            $m.find('.eve-chk-all').prop('checked', false);
            notify(cleared ? 'info' : 'warning', cleared ? ('Cleared ' + cleared + ' selected link(s). Click Save All Changes to apply.') : 'Select one or more rows first.');
        });
        $m.find('.eve-bulk-clear-lan').on('click', function () {
            var cleared = 0;
            $m.find('#eve-tab-links tr[data-is-lan="1"]').each(function () {
                var $sub = $(this).find('.eve-ip-subnet');
                if ($sub.val().trim() || $(this).find('.eve-ip-left').val().trim() || $(this).find('.eve-ip-right').val().trim()) {
                    cleared++;
                }
                $(this).find('.eve-ip-subnet, .eve-ip-left, .eve-ip-right').val('');
                $(this).find('.eve-chk-row').prop('checked', false);
            });
            notify('info', 'Cleared ' + cleared + ' LAN / switch link(s). Click Save All Changes to apply.');
        });
        $m.find('.eve-bulk-clear-all').on('click', function () {
            var cleared = 0;
            $m.find('#eve-tab-links tr[data-link-key]').each(function () {
                if ($(this).find('.eve-ip-subnet').val().trim()) cleared++;
                $(this).find('.eve-ip-subnet, .eve-ip-left, .eve-ip-right').val('');
                $(this).find('.eve-chk-row').prop('checked', false);
            });
            $m.find('.eve-chk-all').prop('checked', false);
            notify('info', 'Cleared ' + cleared + ' link(s). Click Save All Changes to apply.');
        });

        $m.find('.eve-auto-apply').on('click', function () {
            var scheme = $m.find('.eve-auto-scheme').val();
            var base = $m.find('.eve-auto-base').val().trim();
            var overwrite = $m.find('.eve-auto-overwrite').is(':checked');
            var lanMode = $m.find('.eve-st-lanmode').val() || 'private-lan';
            var lanBase = $m.find('.eve-st-lanbase').val() || '192.168';
            var draftPlanNodes = buildDraftPlanNodesMap();
            var linkByKey = {};
            state.topology.forEach(function (lnk) { linkByKey[makeLinkKey(lnk)] = lnk; });

            var seqIdx = 0;
            var filled = 0;
            var skipped = 0;

            var existingDraftLinks = {};
            if (!overwrite) {
                $m.find('#eve-tab-links tr[data-link-key]').each(function () {
                    var k = $(this).attr('data-link-key');
                    var s = $(this).find('.eve-ip-subnet').val().trim();
                    if (s) existingDraftLinks[k] = { subnet: s };
                });
            }

            var lanRes = (lanMode === 'private-lan')
                ? computeLanAssignments(state.topology, state.nodes, existingDraftLinks, {
                    lanPrivateBase: lanBase,
                    planNodes: draftPlanNodes
                })
                : { assignments: {}, lanCount: 0 };
            var lanFilled = 0;

            $m.find('#eve-tab-links tr[data-link-key]').each(function () {
                var $tr = $(this);
                var key = $tr.attr('data-link-key');
                var lf = $tr.attr('data-left-field');
                var rf = $tr.attr('data-right-field');
                var $sub = $tr.find('.eve-ip-subnet');
                var isLan = linkByKey[key] ? isLanLink(linkByKey[key], state.nodes, draftPlanNodes) : ($tr.attr('data-is-lan') === '1');
                var curShared = !!(state.plan.links[key] && state.plan.links[key].hidePill);
                updateRowBadges($tr, isLan, curShared);

                if ($sub.val().trim() && !overwrite) { seqIdx++; return; }

                if (isLan) {
                    if (lanMode === 'private-lan' && lanRes.assignments[key]) {
                        var le = lanRes.assignments[key];
                        $sub.val(le.subnet);
                        $tr.find('.eve-ip-left').val(le[lf] !== undefined ? le[lf] : '');
                        $tr.find('.eve-ip-right').val(le[rf] !== undefined ? le[rf] : '');
                        if (!state.plan.links[key]) state.plan.links[key] = {};
                        state.plan.links[key].hidePill = !!le.hidePill;
                        if (le.gateway) state.plan.links[key].gateway = le.gateway;
                        else delete state.plan.links[key].gateway;
                        updateRowBadges($tr, true, !!le.hidePill);
                        lanFilled++;
                    } else {
                        skipped++;
                    }
                    return;
                }

                var sug;
                if (scheme === 'rpair') {
                    sug = suggestRouterPairSubnet($tr.attr('data-left-name'), $tr.attr('data-right-name'), seqIdx);
                } else if (scheme === 'seq24') {
                    sug = suggestSequentialSubnet(parseCidr(base) ? normalizeCidrForPrefix(base, 24) : '10.0.0.0/24', seqIdx);
                } else {
                    sug = suggestSequentialSubnet(parseCidr(base) ? base : '10.0.0.0/30', seqIdx);
                }
                $sub.val(sug.subnet);
                $tr.find('.eve-ip-left').val(sug.a);
                $tr.find('.eve-ip-right').val(sug.b);
                if (state.plan.links[key]) {
                    delete state.plan.links[key].hidePill;
                    delete state.plan.links[key].gateway;
                }
                updateRowBadges($tr, false, false);
                seqIdx++;
                filled++;
            });
            $m.find('.eve-tabs button[data-tab="eve-tab-links"]').click();
            var parts = [];
            if (filled > 0) parts.push(filled + ' transit link(s)');
            if (lanFilled > 0) parts.push(lanRes.lanCount + ' private LAN(s) (' + formatLanBaseLabel(lanBase) + ')');
            if (skipped > 0) parts.push('skipped ' + skipped + ' LAN link(s)');
            notify('info', 'Auto-filled ' + (parts.length ? parts.join(' + ') : '0 links') + '. Click Save All Changes to apply.');
        });

        $m.find('.eve-ip-save-all').on('click', function () {
            saveIpPlan(collectDraftPlan()).done(function () {
                $m.modal('hide');
                notify('success', 'IP plan saved.');
            }).fail(function (msg) {
                notify('danger', String(msg));
            });
        });
    }

    // ---------------------------------------------------------------------
    // GitHub & Website Publisher Modal
    // ---------------------------------------------------------------------
    function loadGhSettings() {
        try { return JSON.parse(localStorage.getItem('eve_studio_gh') || '{}'); } catch (e) { return {}; }
    }

    function saveGhSettings(obj) {
        try { localStorage.setItem('eve_studio_gh', JSON.stringify(obj)); } catch (e) {}
    }

    function githubApiRequest(method, path, token, body) {
        return fetch('https://api.github.com' + path, {
            method: method,
            headers: {
                'Authorization': 'Bearer ' + token,
                'Accept': 'application/vnd.github+json',
                'Content-Type': 'application/json'
            },
            body: body ? JSON.stringify(body) : undefined
        }).then(function (res) {
            return res.json().then(function (json) {
                if (!res.ok) {
                    var err = new Error((json && json.message) || ('GitHub HTTP ' + res.status));
                    err.status = res.status;
                    throw err;
                }
                return json;
            });
        });
    }

    function githubPutFile(owner, repo, branch, filePath, contentUtf8, isBase64, token, message) {
        var encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
        var apiPath = '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo) + '/contents/' + encodedPath;
        return githubApiRequest('GET', apiPath + '?ref=' + encodeURIComponent(branch), token)
            .then(function (existing) { return existing.sha || null; }, function (err) {
                if (err.status === 404) return null;
                throw err;
            })
            .then(function (sha) {
                var payload = {
                    message: message,
                    branch: branch,
                    content: isBase64 ? contentUtf8 : utf8ToBase64(contentUtf8)
                };
                if (sha) payload.sha = sha;
                return githubApiRequest('PUT', apiPath, token, payload);
            });
    }

    function openPublisherModal() {
        $('.eve-studio-pub-modal').remove();
        var gh = loadGhSettings();
        var $m = $(
            '<div class="modal fade eve-studio-modal eve-studio-pub-modal" tabindex="-1" role="dialog">' +
                '<div class="modal-dialog"><div class="modal-content">' +
                    '<div class="modal-header">' +
                        '<h4 class="modal-title">Publish Lab to GitHub &amp; Website</h4>' +
                        '<button type="button" class="close" data-dismiss="modal">&times;</button>' +
                    '</div>' +
                    '<div class="modal-body" style="padding-top:16px !important;"><div style="padding:30px;text-align:center;color:#6b7280;">Loading lab data...</div></div>' +
                    '<div class="modal-footer"><button type="button" class="btn btn-default" data-dismiss="modal">Close</button></div>' +
                '</div></div>' +
            '</div>'
        );
        $('body').append($m);
        $m.modal('show');

        fetchPublishData().done(function (pubData) {
            renderPublisherBody($m, pubData, gh);
        }).fail(function (msg) {
            $m.find('.modal-body').html('<div class="alert alert-danger">Failed to load publish data: ' + escapeXml(msg) + '</div>');
        });
    }

    function renderPublisherBody($m, pubData, gh) {
        var labName = (pubData.lab && pubData.lab.name) || 'lab';
        var defaultSlug = slugify(labName);
        var plan = normalizePlan(pubData.ipplan && Object.keys(pubData.ipplan).length ? pubData.ipplan : state.plan);

        function buildArtifacts() {
            var slug = slugify($m.find('.eve-pub-slug').val() || defaultSlug);
            var darkSvg = $m.find('.eve-pub-darksvg').is(':checked');
            var useExported = $m.find('.eve-pub-use-exported').is(':checked');
            var includeConfigs = $m.find('.eve-pub-inc-cfg').is(':checked');

            var configs = {};
            if (includeConfigs) {
                Object.keys(pubData.nodes || {}).forEach(function (nid) {
                    var n = pubData.nodes[nid];
                    var safeName = slugify(n.name || ('node-' + nid));
                    var text = (useExported && n.config_data && n.config_data.trim())
                        ? n.config_data
                        : generateNodeCliConfig(nid, pubData.nodes, pubData.topology, plan);
                    if (text && text.trim()) configs[safeName + '.cfg'] = text;
                });
            }

            var svg = generateTopologySvg(pubData, plan, { dark: darkSvg });
            var topoObj = buildTopologyJsonObject(pubData, plan);
            var topoJson = JSON.stringify(topoObj, null, 2);
            return {
                slug: slug,
                svg: svg,
                topology_json: topoJson,
                topology_obj: topoObj,
                readme: generateReadme(pubData, plan, slug, configs),
                html: generateInteractiveHtml(pubData, plan, slug, svg, configs),
                configs: configs
            };
        }

        var bodyHtml =
            '<ul class="eve-tabs">' +
                '<li class="active"><button type="button" data-tab="eve-pub-zip">Preview &amp; Download ZIP</button></li>' +
                '<li><button type="button" data-tab="eve-pub-github">Push to GitHub</button></li>' +
                '<li><button type="button" data-tab="eve-pub-web">Website Embed &amp; Upload</button></li>' +
            '</ul>' +
            '<div class="eve-tab-pane active" id="eve-pub-zip">' +
                '<div class="row" style="margin-bottom:10px;">' +
                    '<div class="col-sm-4"><label>Lab Slug / Folder Name</label><input type="text" class="form-control eve-mono eve-pub-slug" value="' + escapeXml(defaultSlug) + '"/></div>' +
                    '<div class="col-sm-8" style="padding-top:24px;display:flex;flex-wrap:wrap;gap:14px;">' +
                        '<label><input type="checkbox" class="eve-pub-darksvg" checked/> Dark SVG</label>' +
                        '<label><input type="checkbox" class="eve-pub-inc-unl" checked/> Include <code>.unl</code></label>' +
                        '<label><input type="checkbox" class="eve-pub-inc-cfg" checked/> Include <code>configs/</code></label>' +
                        '<label><input type="checkbox" class="eve-pub-use-exported" checked/> Prefer Exported Configs</label>' +
                    '</div>' +
                '</div>' +
                '<div class="eve-svg-preview"></div>' +
                '<div style="display:flex;flex-wrap:wrap;gap:8px;">' +
                    '<button type="button" class="btn eve-btn-primary eve-pub-dl-zip">Download ZIP Bundle</button>' +
                    '<button type="button" class="btn btn-default eve-pub-refresh-svg">Refresh Preview</button>' +
                    '<button type="button" class="btn btn-default eve-pub-export-cfg">Export Running Configs First</button>' +
                '</div>' +
                '<div class="eve-hint">Includes <code>README.md</code>, <code>topology.svg</code>, <code>topology.html</code>, <code>topology.json</code>, <code>&lt;slug&gt;.unl</code>, and <code>configs/*.cfg</code>.</div>' +
            '</div>' +
            '<div class="eve-tab-pane" id="eve-pub-github">' +
                '<div class="row">' +
                    '<div class="col-sm-4 form-group"><label>GitHub Owner</label><input type="text" class="form-control eve-gh-owner" value="' + escapeXml(gh.owner || '') + '" placeholder="your-username"/></div>' +
                    '<div class="col-sm-4 form-group"><label>Repository</label><input type="text" class="form-control eve-gh-repo" value="' + escapeXml(gh.repo || '') + '" placeholder="eve-ng-labs"/></div>' +
                    '<div class="col-sm-4 form-group"><label>Branch</label><input type="text" class="form-control eve-gh-branch" value="' + escapeXml(gh.branch || 'main') + '"/></div>' +
                '</div>' +
                '<div class="row">' +
                    '<div class="col-sm-6 form-group"><label>Folder Path in Repo</label><input type="text" class="form-control eve-mono eve-gh-folder" value="labs/' + escapeXml(defaultSlug) + '"/></div>' +
                    '<div class="col-sm-6 form-group"><label>Commit Message</label><input type="text" class="form-control eve-gh-msg" value="Publish EVE-NG lab: ' + escapeXml(labName) + '"/></div>' +
                '</div>' +
                '<div class="row">' +
                    '<div class="col-sm-8 form-group"><label>GitHub Personal Access Token</label><input type="password" class="form-control eve-mono eve-gh-token" value="' + escapeXml(gh.token || '') + '" placeholder="ghp_... or github_pat_..."/></div>' +
                    '<div class="col-sm-4 form-group" style="padding-top:26px;"><label><input type="checkbox" class="eve-gh-remember"' + (gh.token ? ' checked' : '') + '/> Save token in browser</label></div>' +
                '</div>' +
                '<div style="margin-bottom:10px;"><label><input type="checkbox" class="eve-gh-index" checked/> Update <code>labs-index.json</code> in repo root</label></div>' +
                '<button type="button" class="btn eve-btn-primary eve-gh-push">Push Lab Bundle to GitHub</button>' +
                '<div class="eve-progress-log eve-gh-log" style="display:none;"></div>' +
                '<div class="eve-gh-result" style="margin-top:10px;"></div>' +
            '</div>' +
            '<div class="eve-tab-pane" id="eve-pub-web">' +
                '<div class="eve-panel">' +
                    '<h5>Website <code>&lt;iframe&gt;</code> Embed Code</h5>' +
                    '<input type="text" class="form-control eve-mono eve-web-baseurl" placeholder="https://USERNAME.github.io/eve-ng-labs/labs/' + escapeXml(defaultSlug) + '" value="' + escapeXml(gh.owner && gh.repo ? ('https://' + gh.owner + '.github.io/' + gh.repo + '/labs/' + defaultSlug) : '') + '" style="margin-bottom:8px;"/>' +
                    '<pre class="eve-code-box eve-web-iframe" style="max-height:90px;margin-bottom:8px;"></pre>' +
                    '<button type="button" class="btn eve-btn-primary eve-web-copy-iframe">Copy &lt;iframe&gt; Snippet</button>' +
                '</div>' +
                '<div class="eve-panel">' +
                    '<h5>Standalone Snippets</h5>' +
                    '<button type="button" class="btn btn-default eve-web-copy-card">Copy HTML + SVG Card</button>' +
                    '<button type="button" class="btn btn-default eve-web-copy-readme" style="margin-left:6px;">Copy README Markdown</button>' +
                '</div>' +
                '<div class="eve-panel">' +
                    '<h5>Custom Website Webhook Upload (POST JSON)</h5>' +
                    '<div class="row">' +
                        '<div class="col-sm-7 form-group"><label>Endpoint URL</label><input type="text" class="form-control eve-mono eve-web-url" value="' + escapeXml(gh.webhookUrl || '') + '" placeholder="https://mywebsite.com/api/labs/upload"/></div>' +
                        '<div class="col-sm-5 form-group"><label>Bearer Token (optional)</label><input type="password" class="form-control eve-mono eve-web-token" value="' + escapeXml(gh.webhookToken || '') + '"/></div>' +
                    '</div>' +
                    '<button type="button" class="btn eve-btn-primary eve-web-upload">Upload JSON to Website</button>' +
                '</div>' +
            '</div>';

        $m.find('.modal-body').css('padding-top', '0px').html(bodyHtml);
        bindTabs($m);

        function refreshPreview() {
            var art = buildArtifacts();
            $m.find('.eve-svg-preview').html(art.svg);
            var baseUrl = $m.find('.eve-web-baseurl').val().trim().replace(/\/+$/, '');
            var srcUrl = baseUrl ? (baseUrl + '/topology.html') : './topology.html';
            $m.find('.eve-web-iframe').text('<iframe src="' + srcUrl + '" width="100%" height="620" style="border:1px solid #cbd5e1;border-radius:6px;background:#0b1120;" loading="lazy" allowfullscreen></iframe>');
        }
        refreshPreview();

        $m.find('.eve-pub-darksvg, .eve-pub-slug, .eve-web-baseurl').on('change input', refreshPreview);
        $m.find('.eve-pub-refresh-svg').on('click', refreshPreview);

        $m.find('.eve-pub-export-cfg').on('click', function () {
            var $btn = $(this).prop('disabled', true).text('Exporting...');
            $.ajax({ cache: false, type: 'PUT', url: encodeURI('/api/labs' + getLabPath() + '/nodes/export'), dataType: 'json' })
                .done(function (resp) {
                    notify('success', (resp && resp.message) || 'Configs exported.');
                    fetchPublishData().done(function (fresh) { pubData = fresh; refreshPreview(); });
                })
                .fail(function () { notify('warning', 'Could not export all running configs.'); })
                .always(function () { $btn.prop('disabled', false).text('Export Running Configs First'); });
        });

        $m.find('.eve-pub-dl-zip').on('click', function () {
            var art = buildArtifacts();
            var $btn = $(this).prop('disabled', true).text('Building ZIP...');
            $.ajax({
                cache: false,
                type: 'POST',
                url: studioApiUrl('publish-bundle', getLabPath()),
                contentType: 'application/json',
                dataType: 'json',
                data: JSON.stringify({
                    slug: art.slug,
                    readme: art.readme,
                    svg: art.svg,
                    html: art.html,
                    topology_json: art.topology_json,
                    configs: art.configs,
                    include_unl: $m.find('.eve-pub-inc-unl').is(':checked')
                })
            }).done(function (resp) {
                if (resp && resp.status === 'success' && resp.data && resp.data.url) {
                    notify('success', 'ZIP bundle ready (' + resp.data.file_count + ' files).');
                    var a = document.createElement('a');
                    a.href = resp.data.url;
                    a.download = resp.data.filename || (art.slug + '.zip');
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                } else {
                    notify('danger', (resp && resp.message) || 'Bundle creation failed.');
                }
            }).fail(function (xhr) {
                notify('danger', 'Bundle request failed: ' + (xhr.responseText || xhr.status));
            }).always(function () {
                $btn.prop('disabled', false).text('Download ZIP Bundle');
            });
        });

        $m.find('.eve-gh-push').on('click', function () {
            var owner = $m.find('.eve-gh-owner').val().trim();
            var repo = $m.find('.eve-gh-repo').val().trim();
            var branch = $m.find('.eve-gh-branch').val().trim() || 'main';
            var folder = $m.find('.eve-gh-folder').val().trim().replace(/^\/+|\/+$/g, '');
            var msg = $m.find('.eve-gh-msg').val().trim() || ('Publish lab ' + labName);
            var token = $m.find('.eve-gh-token').val().trim();
            if (!owner || !repo || !token) {
                notify('danger', 'Enter GitHub Owner, Repository, and Personal Access Token.');
                return;
            }
            saveGhSettings({
                owner: owner,
                repo: repo,
                branch: branch,
                token: $m.find('.eve-gh-remember').is(':checked') ? token : '',
                webhookUrl: $m.find('.eve-web-url').val().trim(),
                webhookToken: $m.find('.eve-web-token').val().trim()
            });

            var art = buildArtifacts();
            var queue = [
                { path: (folder ? folder + '/' : '') + 'README.md', content: art.readme, b64: false },
                { path: (folder ? folder + '/' : '') + 'topology.svg', content: art.svg, b64: false },
                { path: (folder ? folder + '/' : '') + 'topology.html', content: art.html, b64: false },
                { path: (folder ? folder + '/' : '') + 'topology.json', content: art.topology_json, b64: false }
            ];
            if ($m.find('.eve-pub-inc-unl').is(':checked') && pubData.unl_base64) {
                queue.push({ path: (folder ? folder + '/' : '') + art.slug + '.unl', content: pubData.unl_base64, b64: true });
            }
            Object.keys(art.configs).forEach(function (fname) {
                queue.push({ path: (folder ? folder + '/' : '') + 'configs/' + fname, content: art.configs[fname], b64: false });
            });

            var $log = $m.find('.eve-gh-log').show().empty();
            var $res = $m.find('.eve-gh-result').empty();
            var $btn = $(this).prop('disabled', true).text('Pushing...');
            function logLine(cls, txt) {
                $log.append('<div class="' + cls + '">' + escapeXml(txt) + '</div>');
                $log.scrollTop($log[0].scrollHeight);
            }

            var chain = Promise.resolve();
            queue.forEach(function (item) {
                chain = chain.then(function () {
                    logLine('info', 'Uploading ' + item.path + ' ...');
                    return githubPutFile(owner, repo, branch, item.path, item.content, item.b64, token, msg).then(function () {
                        logLine('ok', 'Uploaded ' + item.path);
                    });
                });
            });

            if ($m.find('.eve-gh-index').is(':checked')) {
                chain = chain.then(function () {
                    logLine('info', 'Updating labs-index.json ...');
                    return githubApiRequest('GET', '/repos/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo) + '/contents/labs-index.json?ref=' + encodeURIComponent(branch), token)
                        .then(function (resp) {
                            try { return JSON.parse(decodeURIComponent(escape(atob(String(resp.content || '').replace(/\s+/g, ''))))); }
                            catch (e) { return []; }
                        }, function () { return []; })
                        .then(function (arr) {
                            if (!Array.isArray(arr)) arr = [];
                            var entry = {
                                slug: art.slug,
                                name: labName,
                                description: (pubData.lab && pubData.lab.description) || '',
                                author: (pubData.lab && pubData.lab.author) || '',
                                folder: folder,
                                nodes: Object.keys(pubData.nodes || {}).length,
                                links: (pubData.topology || []).length,
                                updated_at: new Date().toISOString()
                            };
                            var idx = -1;
                            arr.forEach(function (e, i) { if (e && e.slug === art.slug) idx = i; });
                            if (idx >= 0) arr[idx] = entry; else arr.push(entry);
                            return githubPutFile(owner, repo, branch, 'labs-index.json', JSON.stringify(arr, null, 2), false, token, msg);
                        })
                        .then(function () { logLine('ok', 'Updated labs-index.json'); });
                });
            }

            chain.then(function () {
                var repoUrl = 'https://github.com/' + owner + '/' + repo + '/tree/' + branch + (folder ? '/' + folder : '');
                var pagesUrl = 'https://' + owner + '.github.io/' + repo + (folder ? '/' + folder : '') + '/topology.html';
                $m.find('.eve-web-baseurl').val('https://' + owner + '.github.io/' + repo + (folder ? '/' + folder : ''));
                refreshPreview();
                $res.html('<div class="alert alert-success" style="margin:0;"><strong>Published!</strong><br/>GitHub: <a href="' + escapeXml(repoUrl) + '" target="_blank">' + escapeXml(repoUrl) + '</a><br/>Pages: <a href="' + escapeXml(pagesUrl) + '" target="_blank">' + escapeXml(pagesUrl) + '</a></div>');
                notify('success', 'Lab pushed to GitHub.');
            }).catch(function (err) {
                logLine('err', 'Error: ' + err.message);
                notify('danger', 'GitHub push failed: ' + err.message);
            }).then(function () {
                $btn.prop('disabled', false).text('Push Lab Bundle to GitHub');
            });
        });

        $m.find('.eve-web-copy-iframe').on('click', function () { copyToClipboard($m.find('.eve-web-iframe').text(), $(this)); });
        $m.find('.eve-web-copy-card').on('click', function () {
            var art = buildArtifacts();
            copyToClipboard('<div style="background:#0f172a;color:#f1f5f9;border:1px solid #334155;border-radius:6px;padding:16px;font-family:sans-serif;"><h3 style="margin:0 0 10px 0;">' + escapeXml(labName) + '</h3>' + art.svg + '</div>', $(this));
        });
        $m.find('.eve-web-copy-readme').on('click', function () { copyToClipboard(buildArtifacts().readme, $(this)); });
        $m.find('.eve-web-upload').on('click', function () {
            var url = $m.find('.eve-web-url').val().trim();
            var tok = $m.find('.eve-web-token').val().trim();
            if (!url) { notify('danger', 'Enter your website upload endpoint URL.'); return; }
            var art = buildArtifacts();
            var headers = { 'Content-Type': 'application/json' };
            if (tok) headers['Authorization'] = 'Bearer ' + tok;
            var $btn = $(this).prop('disabled', true).text('Uploading...');
            fetch(url, {
                method: 'POST',
                headers: headers,
                body: JSON.stringify({
                    lab: pubData.lab,
                    slug: art.slug,
                    readme: art.readme,
                    svg: art.svg,
                    html: art.html,
                    topology: art.topology_obj,
                    configs: art.configs,
                    unl_base64: pubData.unl_base64
                })
            }).then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status);
                notify('success', 'Uploaded to website endpoint.');
            }).catch(function (err) {
                notify('danger', 'Upload failed: ' + err.message);
            }).then(function () {
                $btn.prop('disabled', false).text('Upload JSON to Website');
            });
        });
    }

    // ---------------------------------------------------------------------
    // Event Hooks
    // ---------------------------------------------------------------------
    $(document).on('eve:topologyRendered', function (e, payload) {
        state.labPath = getLabPath();
        state.nodes = (payload && payload.nodes) || {};
        state.networks = (payload && payload.networks) || {};
        state.topology = (payload && payload.topology) || [];
        state.labinfo = (payload && payload.labinfo) || {};
        closePopover();
        fetchIpPlan(state.labPath).done(function (plan) {
            state.plan = plan;
            applyOverlays();
        });
    });

    $(document).on('mousemove mouseup', function () {
        if ($('#lab-viewport .eve-subnet-pill-inner').length) {
            updatePillRotations();
        }
    });

    $(document).on('mousedown', function (e) {
        if ($('.eve-ip-popover').length && !$(e.target).closest('.eve-ip-popover, .eve-subnet-overlay').length) {
            closePopover();
        }
    });

    $(document).on('click', '.action-eve-ipplanner', function (e) { e.preventDefault(); openIpPlannerModal(); });
    $(document).on('click', '.action-eve-publish', function (e) { e.preventDefault(); openPublisherModal(); });
    $(document).on('click', '.action-conn-editip', function (e) {
        e.preventDefault();
        $('#context-menu').remove();
        var conn = window.connToDel;
        if (conn && conn._eveLink) openQuickIpPopover(conn._eveLink, e.pageX, e.pageY);
        else notify('warning', 'Reload topology and try again.');
    });
    $(document).on('click', '.action-node-ipnotes', function (e) {
        e.preventDefault();
        $('#context-menu').remove();
        var nid = $(this).attr('data-path');
        if (nid) openNodeNotesModal(nid);
    });
    $(document).on('click', '.action-node-copycli', function (e) {
        e.preventDefault();
        $('#context-menu').remove();
        var nid = $(this).attr('data-path');
        if (!nid) return;
        copyToClipboard(generateNodeCliConfig(nid, state.nodes, state.topology, state.plan), null);
    });

    root.EveStudio = $.extend({}, pureApi, {
        getState: function () { return state; },
        openIpPlanner: openIpPlannerModal,
        openPublisher: openPublisherModal,
        applyOverlays: applyOverlays
    });

})(typeof window !== 'undefined' ? window : globalThis);
