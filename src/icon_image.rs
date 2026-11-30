//! 업로드 이미지 정규화(프로젝트 아이콘 사진).
//!
//! - 받는 형식은 내용으로 판별한 PNG·JPEG·GIF·WebP뿐이다(요청 Content-Type·확장자를 믿지 않음). SVG·HTML 등 능동 콘텐츠는 거절한다.
//! - 2MiB·4096×4096·할당 64MiB 안에서 실제로 디코딩하고, 첫 프레임만 256px 안의 PNG로 다시 인코딩해 저장한다.
//!   원본 바이트·메타데이터(EXIF 위치 등)·다중 형식(polyglot) 내용은 저장하지 않는다.
//! - 응답은 `image/png` + `nosniff` + sandbox CSP로 내보낸다. 파일 경로 참조는 받지 않는다(서버 파일 접근 경로가 없음).

use crate::error::{ApiError, ApiResult};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};

pub const MAX_BYTES: usize = 2 * 1024 * 1024;
const MAX_SIDE: u32 = 4096;
const SIZE: u32 = 256;

/// 검사·디코딩 뒤 정사각 크기 안으로 줄인 PNG(바이트, 원본 형식, 결과 폭·높이).
pub fn normalize(bytes: &[u8]) -> ApiResult<(Vec<u8>, &'static str, u32, u32)> {
    if bytes.is_empty() || bytes.len() > MAX_BYTES {
        return Err(ApiError::new(StatusCode::PAYLOAD_TOO_LARGE, "too_large", "이미지는 2MiB 이하여야 합니다"));
    }
    let mime = crate::attachments::sniff(bytes);
    let format = match mime {
        "image/png" => image::ImageFormat::Png,
        "image/jpeg" => image::ImageFormat::Jpeg,
        "image/gif" => image::ImageFormat::Gif,
        "image/webp" => image::ImageFormat::WebP,
        _ => return Err(ApiError::unsupported("PNG·JPEG·GIF·WebP 이미지만 쓸 수 있습니다(SVG 등 능동 콘텐츠는 받지 않습니다)")),
    };
    let invalid = || ApiError::invalid(format!("이미지를 읽을 수 없습니다(최대 {MAX_SIDE}×{MAX_SIDE})"));
    let mut reader = image::ImageReader::with_format(std::io::Cursor::new(bytes), format);
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_SIDE);
    limits.max_image_height = Some(MAX_SIDE);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let img = reader.decode().map_err(|_| invalid())?;
    let img = if img.width() > SIZE || img.height() > SIZE { img.thumbnail(SIZE, SIZE) } else { img };
    let mut out = std::io::Cursor::new(vec![]);
    img.to_rgba8().write_to(&mut out, image::ImageFormat::Png).map_err(|_| invalid())?;
    Ok((out.into_inner(), mime, img.width(), img.height()))
}

pub(crate) fn png_response(headers: &HeaderMap, png: Vec<u8>, sha: &str) -> ApiResult<Response> {
    let etag = format!("\"{sha}\"");
    let mut res = if headers.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok()) == Some(etag.as_str()) {
        StatusCode::NOT_MODIFIED.into_response()
    } else {
        (StatusCode::OK, png).into_response()
    };
    let h = res.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("image/png"));
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static("default-src 'none'; sandbox"));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-cache"));
    h.insert(header::ETAG, HeaderValue::from_str(&etag).map_err(|e| ApiError::internal(e.to_string()))?);
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn encode(img: image::DynamicImage, f: image::ImageFormat) -> Vec<u8> {
        let mut c = std::io::Cursor::new(vec![]);
        img.write_to(&mut c, f).unwrap();
        c.into_inner()
    }

    #[test]
    fn accepts_raster_images_reencodes_to_bounded_png_and_rejects_active_or_broken_content() {
        let big = image::DynamicImage::ImageRgb8(image::RgbImage::from_pixel(1000, 500, image::Rgb([10, 200, 30])));
        let (png, mime, w, h) = normalize(&encode(big, image::ImageFormat::Jpeg)).unwrap();
        assert_eq!((mime, w, h), ("image/jpeg", 256, 128));
        assert_eq!(crate::attachments::sniff(&png), "image/png");
        let small = image::DynamicImage::ImageRgba8(image::RgbaImage::from_pixel(16, 16, image::Rgba([1, 2, 3, 255])));
        assert_eq!(normalize(&encode(small, image::ImageFormat::WebP)).unwrap().2, 16, "작은 이미지는 키우지 않는다");
        let svg = br#"<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>"#;
        assert_eq!(normalize(svg).unwrap_err().code, "unsupported");
        assert_eq!(normalize(b"<html><script>x</script>").unwrap_err().code, "unsupported");
        // PNG 서명만 있고 내용이 깨진 파일
        let mut broken = b"\x89PNG\r\n\x1a\n".to_vec();
        broken.extend([0u8; 64]);
        assert_eq!(normalize(&broken).unwrap_err().code, "invalid_request");
        assert_eq!(normalize(&vec![0u8; MAX_BYTES + 1]).unwrap_err().code, "too_large");
    }
}
