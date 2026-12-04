function publicConcertFields() {
  return "concertId artist slug description publishedAt thumbnailUrl youtube.videoId youtube.viewCount youtube.likeCount";
}

function getThumbnailProxyUrl(req, concertId) {
  return `${req.protocol}://${req.get("host")}/api/concerts/${concertId}/thumbnail`;
}

function toPublicConcert(concert, req) {
  const publicConcert = {
    concertId: concert.concertId,
    artist: concert.artist,
    slug: concert.slug,
    description: concert.description,
    publishedAt: concert.publishedAt,
  };
  const { youtube } = concert;

  return {
    ...publicConcert,
    thumbnailUrl: getThumbnailProxyUrl(req, concert.concertId),
    youtube: youtube
      ? {
          videoId: youtube.videoId,
          viewCount: youtube.viewCount,
          likeCount: youtube.likeCount,
        }
      : undefined,
  };
}

module.exports = { publicConcertFields, toPublicConcert };
