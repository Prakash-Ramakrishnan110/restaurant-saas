import asyncio
import hashlib
import logging
from pathlib import Path

from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

VOICE_MAP: dict[str, str] = {
    "EN": "en-IN-NeerjaNeural",
    "TA": "ta-IN-PallaviNeural",
    "HI": "hi-IN-SwaraNeural",
    "TE": "te-IN-ShrutiNeural",
    "KN": "kn-IN-SapnaNeural",
    "ML": "ml-IN-SobhanaNeural",
}


async def _generate_edge_tts_bytes(text: str, voice: str, rate_str: str) -> bytes:
    import edge_tts

    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate_str)
    chunks: list[bytes] = []
    async for chunk in communicate.stream():
        if chunk.get("type") == "audio":
            data = chunk.get("data")
            if isinstance(data, bytes | bytearray):
                chunks.append(bytes(data))
    return b"".join(chunks)


def synthesize_tts_mp3(text: str, lang_code: str = "EN", rate: float = 1.0) -> bytes:
    """Synthesize MP3 speech using Edge Neural TTS with Redis + disk caching."""
    clean_text = " ".join(str(text).split())[:220]
    if not clean_text:
        return b""

    code = str(lang_code or "EN").upper()
    voice = VOICE_MAP.get(code, VOICE_MAP["EN"])
    clamped_rate = max(0.7, min(1.4, float(rate or 1.0)))
    pct = round((clamped_rate - 1.0) * 100)
    rate_str = f"{pct:+d}%"

    digest = hashlib.sha256(f"{voice}:{rate_str}:{clean_text}".encode()).hexdigest()
    cache_key = f"tts_mp3:{digest}"
    cached = cache.get(cache_key)
    if isinstance(cached, bytes | bytearray) and len(cached) > 0:
        return bytes(cached)

    tts_dir = Path(settings.MEDIA_ROOT) / "tts"
    tts_file = tts_dir / f"{digest}.mp3"
    if tts_file.is_file():
        try:
            data = tts_file.read_bytes()
            if data:
                cache.set(cache_key, data, timeout=60 * 60 * 24 * 7)
                return data
        except OSError:
            pass

    audio_bytes = asyncio.run(_generate_edge_tts_bytes(clean_text, voice, rate_str))
    if not audio_bytes:
        return b""

    cache.set(cache_key, audio_bytes, timeout=60 * 60 * 24 * 7)
    try:
        tts_dir.mkdir(parents=True, exist_ok=True)
        tts_file.write_bytes(audio_bytes)
    except OSError as exc:
        logger.debug("Unable to cache TTS mp3 on disk: %s", exc)

    return audio_bytes
