const LISTENBRAINZ_USERNAME = process.env.LISTENBRAINZ_USERNAME;
const SPOTIFY_CLIENT_ID = process.env.SPOTIFY_CLIENT_ID;
const SPOTIFY_CLIENT_SECRET = process.env.SPOTIFY_CLIENT_SECRET;

export interface SpotifyTrack {
     id: string;
     name: string;
     artists: { name: string }[];
     album: {
          images: { url: string }[];
          name: string;
     };
     type: 'track';
     duration_ms: number;
     external_urls: {
          spotify: string;
     };
     is_playing?: boolean;
}

interface ListenBrainzAdditionalInfo {
     artist_names?: string[];
     duration_ms?: number;
     origin_url?: string;
     spotify_id?: string;
}

interface ListenBrainzTrackMetadata {
     artist_name?: string;
     release_name?: string;
     track_name?: string;
     additional_info?: ListenBrainzAdditionalInfo;
}

interface ListenBrainzListen {
     listened_at?: number;
     recording_msid?: string;
     track_metadata?: ListenBrainzTrackMetadata;
}

interface ListenBrainzRecordingStat {
     artist_name?: string;
     release_name?: string;
     track_name?: string;
     recording_mbid?: string;
     listen_count?: number;
}

// Mendapatkan token generic dari Spotify (jika tersedia) untuk fallback cover image
async function getSpotifyGenericToken() {
     if (!SPOTIFY_CLIENT_ID || !SPOTIFY_CLIENT_SECRET) return null;

     const basic = Buffer.from(`${SPOTIFY_CLIENT_ID}:${SPOTIFY_CLIENT_SECRET}`).toString('base64');
     try {
          const response = await fetch('https://accounts.spotify.com/api/token', {
               method: 'POST',
               headers: {
                    Authorization: `Basic ${basic}`,
                    'Content-Type': 'application/x-www-form-urlencoded',
               },
               body: new URLSearchParams({ grant_type: 'client_credentials' }),
               next: { revalidate: 3500 }
          });
          if (!response.ok) return null;
          const data = await response.json();
          return data.access_token || null;
     } catch (e) {
          console.error("Failed to get spotify generic token", e);
          return null;
     }
}

// Mencari album cover di Spotify berdasarkan nama lagu dan artis
async function getSpotifyCover(trackName: string, artistName: string, token: string): Promise<{ url: string }[] | null> {
     try {
          const query = encodeURIComponent(`track:${trackName} artist:${artistName}`);
          const response = await fetch(`https://api.spotify.com/v1/search?q=${query}&type=track&limit=1`, {
               headers: { Authorization: `Bearer ${token}` }
          });
          if (!response.ok) return null;
          const data = await response.json();
          const spotifyTrack = data.tracks?.items?.[0];

          if (spotifyTrack?.album?.images?.length > 0) {
               return spotifyTrack.album.images;
          }
          return null;
     } catch {
          return null;
     }
}

// Mencari album cover di iTunes (Gratis, tanpa auth, resolusi tinggi)
async function getItunesCover(trackName: string, artistName: string): Promise<{ url: string }[] | null> {
     try {
          const cleanTrack = trackName.replace(/\s*[\(\[].*?[\)\]]/g, '').trim();
          const cleanArtist = artistName.replace(/\s*[\(\[].*?[\)\]]/g, '').trim();
          const query = encodeURIComponent(`${cleanTrack} ${cleanArtist}`);

          const response = await fetch(`https://itunes.apple.com/search?term=${query}&entity=song&limit=1`, {
               next: { revalidate: 86400 }
          });

          if (!response.ok) return null;
          const data = await response.json();
          const item = data.results?.[0];

          if (item?.artworkUrl100) {
               const highResUrl = item.artworkUrl100.replace('100x100bb', '600x600bb');
               return [
                    { url: highResUrl },
                    { url: item.artworkUrl100 }
               ];
          }
          return null;
     } catch {
          return null;
     }
}

function getSpotifyUrl(trackName: string, artistName: string, info?: ListenBrainzAdditionalInfo): string {
     if (info?.spotify_id && /^https?:\/\//i.test(info.spotify_id)) {
          return info.spotify_id;
     }
     if (info?.origin_url && /^https?:\/\//i.test(info.origin_url)) {
          return info.origin_url;
     }
     return `https://open.spotify.com/search/${encodeURIComponent(`${trackName} ${artistName}`)}`;
}

function mapListenBrainzListen(listen: ListenBrainzListen, isPlaying: boolean = false): SpotifyTrack | null {
     const meta = listen.track_metadata;
     const trackName = meta?.track_name?.trim();
     if (!trackName) return null;

     const artistNames = meta?.additional_info?.artist_names?.length
          ? meta.additional_info.artist_names
          : [meta?.artist_name?.trim() || 'Unknown Artist'];
     const primaryArtist = artistNames.join(', ');
     const albumName = meta?.release_name?.trim() || trackName;

     return {
          id: `${listen.recording_msid || trackName}-${primaryArtist}`.replace(/\s+/g, '-').toLowerCase(),
          name: trackName,
          artists: artistNames.map((name) => ({ name })),
          album: {
               images: [],
               name: albumName,
          },
          type: 'track',
          duration_ms: meta?.additional_info?.duration_ms || 180000,
          external_urls: {
               spotify: getSpotifyUrl(trackName, primaryArtist, meta?.additional_info),
          },
          is_playing: isPlaying,
     };
}

function mapListenBrainzRecordingStat(stat: ListenBrainzRecordingStat): SpotifyTrack | null {
     const trackName = stat.track_name?.trim();
     if (!trackName) return null;

     const artistName = stat.artist_name?.trim() || 'Unknown Artist';
     const albumName = stat.release_name?.trim() || trackName;

     return {
          id: `${stat.recording_mbid || trackName}-${artistName}`.replace(/\s+/g, '-').toLowerCase(),
          name: trackName,
          artists: [{ name: artistName }],
          album: {
               images: [],
               name: albumName,
          },
          type: 'track',
          duration_ms: 180000,
          external_urls: {
               spotify: `https://open.spotify.com/search/${encodeURIComponent(`${trackName} ${artistName}`)}`,
          },
          is_playing: false,
     };
}

// Memperkaya track dengan cover image berkualitas tinggi (iTunes -> fallback Spotify)
async function enrichTracksWithImages(tracks: SpotifyTrack[]): Promise<SpotifyTrack[]> {
     const token = await getSpotifyGenericToken();

     return await Promise.all(tracks.map(async (track) => {
          if (!track.album.images || track.album.images.length === 0) {
               const artistQuery = track.artists[0]?.name || '';

               const itunesImages = await getItunesCover(track.name, artistQuery);
               if (itunesImages && itunesImages.length > 0) {
                    return {
                         ...track,
                         album: { ...track.album, images: itunesImages }
                    };
               }

               if (token) {
                    const spotifyImages = await getSpotifyCover(track.name, artistQuery, token);
                    if (spotifyImages && spotifyImages.length > 0) {
                         return {
                              ...track,
                              album: { ...track.album, images: spotifyImages }
                         };
                    }
               }
          }
          return track;
     }));
}

async function fetchRecentListens(count: number = 100, noStore: boolean = false): Promise<ListenBrainzListen[]> {
     if (!LISTENBRAINZ_USERNAME) return [];

     const url = `https://api.listenbrainz.org/1/user/${encodeURIComponent(LISTENBRAINZ_USERNAME)}/listens?count=${count}`;
     const response = await fetch(url, noStore ? { cache: 'no-store' } : { next: { revalidate: 300 } });

     if (!response.ok || response.status === 204) return [];

     const data = await response.json();
     return Array.isArray(data?.payload?.listens) ? data.payload.listens : [];
}

function aggregateTopTracksFromListens(
     listens: ListenBrainzListen[],
     maxAgeDays: number,
     limit: number
): SpotifyTrack[] {
     const cutoffTs = Math.floor(Date.now() / 1000) - maxAgeDays * 86400;
     const inRange = listens.filter((item) => !item.listened_at || item.listened_at >= cutoffTs);
     const source = inRange.length > 0 ? inRange : listens;

     const counts = new Map<string, { track: SpotifyTrack; count: number; latestTs: number }>();

     for (const listen of source) {
          const mapped = mapListenBrainzListen(listen, false);
          if (!mapped) continue;

          const key = `${mapped.name.toLowerCase()}::${mapped.artists.map((a) => a.name.toLowerCase()).join(',')}`;
          const listenedAt = listen.listened_at || 0;
          const existing = counts.get(key);

          if (existing) {
               existing.count += 1;
               if (listenedAt > existing.latestTs) {
                    existing.latestTs = listenedAt;
               }
          } else {
               counts.set(key, { track: mapped, count: 1, latestTs: listenedAt });
          }
     }

     return Array.from(counts.values())
          .sort((a, b) => (b.count - a.count) || (b.latestTs - a.latestTs))
          .slice(0, limit)
          .map((entry) => entry.track);
}

export async function getNowPlaying(): Promise<SpotifyTrack | null> {
     if (!LISTENBRAINZ_USERNAME) return null;

     try {
          const response = await fetch(
               `https://api.listenbrainz.org/1/user/${encodeURIComponent(LISTENBRAINZ_USERNAME)}/playing-now`,
               { cache: 'no-store' }
          );

          if (!response.ok || response.status === 204) return null;

          const data = await response.json();
          const listen: ListenBrainzListen | undefined = data?.payload?.listens?.[0];
          if (!listen) return null;

          const mappedTrack = mapListenBrainzListen(listen, true);
          if (!mappedTrack) return null;

          const enriched = await enrichTracksWithImages([mappedTrack]);
          return enriched[0];
     } catch (e) {
          console.error("ListenBrainz now playing error:", e);
          return null;
     }
}

export async function getTopTracks(
     timeRange: 'short_term' | 'medium_term' | 'long_term' = 'medium_term',
     limit: number = 8
): Promise<SpotifyTrack[]> {
     if (!LISTENBRAINZ_USERNAME) return [];

     let lbRange = 'half_yearly';
     let fallbackDays = 180;
     if (timeRange === 'short_term') {
          lbRange = 'this_month';
          fallbackDays = 30;
     } else if (timeRange === 'long_term') {
          lbRange = 'all_time';
          fallbackDays = 3650;
     }

     try {
          const response = await fetch(
               `https://api.listenbrainz.org/1/stats/user/${encodeURIComponent(LISTENBRAINZ_USERNAME)}/recordings?range=${lbRange}&count=${limit}`,
               { next: { revalidate: 3600 } }
          );

          if (response.ok && response.status !== 204) {
               const data = await response.json();
               const recordings: ListenBrainzRecordingStat[] = Array.isArray(data?.payload?.recordings)
                    ? data.payload.recordings
                    : [];

               const mappedTracks = recordings
                    .map(mapListenBrainzRecordingStat)
                    .filter((t): t is SpotifyTrack => t !== null);

               if (mappedTracks.length > 0) {
                    return await enrichTracksWithImages(mappedTracks);
               }
          }

          // Fallback: hitung top tracks dari riwayat listens terbaru (berguna saat akun baru / stats 204)
          const recentListens = await fetchRecentListens(100, false);
          const aggregatedTracks = aggregateTopTracksFromListens(recentListens, fallbackDays, limit);
          return await enrichTracksWithImages(aggregatedTracks);
     } catch (e) {
          console.error("ListenBrainz top tracks error:", e);
          return [];
     }
}

export async function getRecentlyPlayed(limit: number = 10): Promise<SpotifyTrack[]> {
     if (!LISTENBRAINZ_USERNAME) return [];

     try {
          const listens = await fetchRecentListens(limit, true);
          const mappedTracks = listens
               .map((listen) => mapListenBrainzListen(listen, false))
               .filter((t): t is SpotifyTrack => t !== null);

          return await enrichTracksWithImages(mappedTracks);
     } catch (e) {
          console.error("ListenBrainz recently played error:", e);
          return [];
     }
}
