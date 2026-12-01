package application

import (
	"encoding/binary"
	"io"
)

// verifyFilmContainer checks the declared extent of the finished MP4 and requires
// its file type, playback metadata and media data before making it public.
func verifyFilmContainer(r io.Reader, size int64) error {
	var header [8]byte
	var fileType, metadata, media bool
	for remaining := size; remaining > 0; {
		if remaining < 8 {
			return ErrAssetObject
		}
		if _, err := io.ReadFull(r, header[:]); err != nil {
			return ErrAssetObject
		}
		length := int64(binary.BigEndian.Uint32(header[:4]))
		kind := string(header[4:8])
		var headerBytes int64 = 8
		switch length {
		case 0:
			length = remaining
		case 1:
			if _, err := io.ReadFull(r, header[:]); err != nil {
				return ErrAssetObject
			}
			length = int64(binary.BigEndian.Uint64(header[:]))
			headerBytes = 16
		}
		if length < headerBytes || length > remaining {
			return ErrAssetObject
		}
		payload := length - headerBytes
		switch kind {
		case "ftyp":
			fileType = fileType || payload >= 8
		case "moov":
			metadata = metadata || payload >= 8
		case "mdat":
			media = media || payload > 0
		}
		if _, err := io.CopyN(io.Discard, r, payload); err != nil {
			return ErrAssetObject
		}
		remaining -= length
	}
	if !fileType || !metadata || !media {
		return ErrAssetObject
	}
	return nil
}
