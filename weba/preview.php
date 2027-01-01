<?php
if (!defined('LC_WEBA_REQUEST') || !isset($who, $input)) { http_response_code(404); exit; }

function lcPublicIP($ip) {
    if (!filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4|FILTER_FLAG_NO_PRIV_RANGE|FILTER_FLAG_NO_RES_RANGE)) return false;
    return !preg_match('/^(?:0\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|169\.254\.|192\.0\.|192\.88\.99\.|198\.(?:1[89]\.|51\.100\.)|203\.0\.113\.|22[4-9]\.|23\d\.|24\d\.|25\d\.)/', $ip);
}
function lcFetchMeta($url, $image = false, $depth = 0) {
    if ($depth > 2 || strlen($url)>2048 || !filter_var($url,FILTER_VALIDATE_URL) || str_contains($url,chr(92))) return null;
    $p=parse_url($url);
    $host=strtolower($p['host'] ?? '');
    $scheme=strtolower($p['scheme'] ?? '');
    if (!in_array($scheme,['http','https'],true) || isset($p['user']) || isset($p['port'])
        || !preg_match('/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/D',$host)) return null;
    $ips=gethostbynamel($host);
    if (!$ips) return null;
    foreach ($ips as $ip) if (!lcPublicIP($ip)) return null;
    $port=$scheme==='https'?443:80;
    $body='';
    $limit=$image?350000:196608;
    if (!function_exists('curl_init') || !class_exists('DOMDocument')) return null;
    $ch=curl_init($url);
    if (PHP_OS_FAMILY === 'Windows' && defined('CURLSSLOPT_NATIVE_CA')) {
        curl_setopt($ch, CURLOPT_SSL_OPTIONS, CURLSSLOPT_NATIVE_CA);
    }
    curl_setopt_array($ch,[
        CURLOPT_RESOLVE=>["$host:$port:".$ips[0]], CURLOPT_PROXY=>'', CURLOPT_FOLLOWLOCATION=>false,
        CURLOPT_CONNECTTIMEOUT=>2,CURLOPT_TIMEOUT=>4,CURLOPT_USERAGENT=>'LiquidChatPreview/1.0',
        CURLOPT_WRITEFUNCTION=>function($ch,$chunk) use (&$body,$limit){
            $body.=substr($chunk,0,$limit-strlen($body));
            return strlen($body)>=$limit?0:strlen($chunk);
        }
    ]);
    $ok=curl_exec($ch);
    $status=curl_getinfo($ch,CURLINFO_RESPONSE_CODE);
    $redirect=curl_getinfo($ch,CURLINFO_REDIRECT_URL);
    $type=strtolower((string)curl_getinfo($ch,CURLINFO_CONTENT_TYPE));
    if ($status>=300 && $status<400 && $redirect) {
        if (str_starts_with($redirect, '//')) {
            $redirect = $scheme . ':' . $redirect;
        } elseif (str_starts_with($redirect, '/')) {
            $redirect = $scheme . '://' . $host . $redirect;
        } elseif (!parse_url($redirect, PHP_URL_SCHEME)) {
            $base = $p['path'] ?? '/';
            $dir = strrpos($base, '/') !== false ? substr($base, 0, strrpos($base, '/') + 1) : '/';
            $redirect = $scheme . '://' . $host . $dir . $redirect;
        }
        return lcFetchMeta($redirect,$image,$depth+1);
    }
    if ($status!==200 || (!$ok && strlen($body)<$limit)) return null;
    if ($image) {
        $info=@getimagesizefromstring($body);
        if (!$ok || !$info || $info[0]*$info[1]>8000000 || !in_array($info['mime'],['image/jpeg','image/png','image/webp'],true)) return null;
        return 'data:'.$info['mime'].';base64,'.base64_encode($body);
    }
    if (!str_starts_with($type,'text/html') || !$body) return null;
    $doc=new DOMDocument();
    if (!@$doc->loadHTML('<?xml encoding="UTF-8">'.$body,LIBXML_NONET|LIBXML_NOERROR|LIBXML_NOWARNING)) return null;
    $meta=[];
    foreach ($doc->getElementsByTagName('meta') as $tag) {
        $key=strtolower($tag->getAttribute('property') ?: $tag->getAttribute('name'));
        $meta[$key]=trim($tag->getAttribute('content'));
    }
    $title=$meta['og:title'] ?? $meta['twitter:title'] ?? $doc->getElementsByTagName('title')->item(0)?->textContent ?? '';
    $desc=$meta['og:description'] ?? $meta['description'] ?? $meta['twitter:description'] ?? '';
    $img=$meta['og:image'] ?? $meta['twitter:image'] ?? '';
    if (str_starts_with($img,'//')) $img=$scheme.':'.$img;
    elseif (str_starts_with($img,'/')) $img=$scheme.'://'.$host.$img;
    elseif ($img && !parse_url($img, PHP_URL_SCHEME)) {
        $base = $p['path'] ?? '/';
        $img = $scheme.'://'.$host.substr($base, 0, strrpos($base, '/') + 1).$img;
    }
    if (!$title && !$desc) return null;
    return ['title'=>mb_substr(trim($title),0,150),'description'=>mb_substr($desc,0,300),
        'image'=>$img?lcFetchMeta($img,true):null];
}
session_write_close();
kok(['preview'=>lcFetchMeta((string)($input['url'] ?? ''))]);
