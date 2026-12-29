/** The opening names as resources: an overview by family, and every line of one ECO code. */
import { ResourceTemplate, type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { ErrorCode, McpError } from '@modelcontextprotocol/sdk/types.js'
import { openingCount, openingFamilies, openingsByEco, OPENINGS_SOURCE } from './openings/openings.js'

const JSON_TYPE = 'application/json'

const json = (uri: URL, data: object) => ({
  contents: [{ uri: uri.href, mimeType: JSON_TYPE, text: JSON.stringify(data) }],
})

export function registerResources(server: McpServer): void {
  server.registerResource(
    'openings',
    'chess://openings',
    {
      title: 'Chess openings by family',
      description: 'Every opening family with its ECO codes, number of named lines and a guide link where one exists.',
      mimeType: JSON_TYPE,
    },
    async (uri) => json(uri, { source: OPENINGS_SOURCE, positions: openingCount(), families: openingFamilies() })
  )

  server.registerResource(
    'openings_by_eco',
    new ResourceTemplate('chess://openings/{eco}', { list: undefined }),
    {
      title: 'Openings of one ECO code',
      description: 'All named lines of an ECO code from A00 to E99, e.g. chess://openings/B90, with their moves.',
      mimeType: JSON_TYPE,
    },
    async (uri, { eco }) => {
      const code = String(eco).toUpperCase()
      const openings = openingsByEco(code)
      if (!openings.length) {
        throw new McpError(ErrorCode.InvalidParams, `No openings for "${code}". ECO codes run from A00 to E99.`)
      }
      return json(uri, { source: OPENINGS_SOURCE, eco: code, openings })
    }
  )
}
