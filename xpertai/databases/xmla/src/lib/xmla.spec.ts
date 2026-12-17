import 'reflect-metadata'
import { readFileSync } from 'node:fs'
import { AxiosError, AxiosHeaders } from 'axios'
import type { AxiosRequestConfig, AxiosResponse } from 'axios'
import { DATASOURCE_STRATEGY } from '@xpert-ai/plugin-sdk'
import plugin, {
  XMLA_TYPE,
  XMLARunner,
  XmlaDataSourceStrategy,
  XmlaHttpClient,
  XmlaHttpClientFactory,
  XmlaSoapFaultError,
  buildXmlaDiscoverEnvelope,
  parseXmlaRowset
} from '../index.js'

interface HttpCall {
  url: string
  body: string
  config: AxiosRequestConfig
}

interface XmlaFixtureField {
  name: string
  type?: string
  nullable?: boolean
}

interface XmlaFixtureRow {
  [fieldName: string]: string | number | boolean | null
}

class FakeXmlaHttpClient implements XmlaHttpClient {
  readonly calls: HttpCall[] = []

  constructor(
    private readonly handler: (
      call: HttpCall,
      index: number
    ) => AxiosResponse<unknown> | Promise<AxiosResponse<unknown>>
  ) {}

  async post(url: string, body: string, config: AxiosRequestConfig): Promise<AxiosResponse<unknown>> {
    const call = { url, body, config }
    this.calls.push(call)
    return this.handler(call, this.calls.length - 1)
  }
}

const options = {
  host: 'bw.example.com',
  port: 443,
  username: 'analyst',
  password: 'secret',
  path: 'sap/bw/xml/soap/xmla',
  use_ssl: true,
  disable_reject_cert: true,
  data_source_info: 'SAP BW'
}

function createRunner(client: XmlaHttpClient): XMLARunner {
  const factory: XmlaHttpClientFactory = () => client
  return new XMLARunner(options, factory)
}

function httpResponse(data: unknown, status = 200, cookie?: string[]): AxiosResponse<unknown> {
  return {
    data,
    status,
    statusText: status === 200 ? 'OK' : 'Unauthorized',
    headers: new AxiosHeaders(cookie ? { 'set-cookie': cookie } : undefined),
    config: {
      headers: new AxiosHeaders()
    }
  }
}

function rowsetResponse(fields: XmlaFixtureField[], rows: XmlaFixtureRow[]): string {
  const fieldSchema = fields
    .map(
      ({ name, type = 'xsd:string', nullable = false }) =>
        `<xsd:element sql:field="${name}" name="${name}" ` + `type="${type}"${nullable ? ' minOccurs="0"' : ''}/>`
    )
    .join('')
  const rowData = rows
    .map(
      (row) =>
        '<row>' +
        Object.entries(row)
          .map(([name, value]) =>
            value === null ? `<${name} xsi:nil="true"/>` : `<${name}>${escapeXmlFixture(value)}</${name}>`
          )
          .join('') +
        '</row>'
    )
    .join('')
  return [
    '<?xml version="1.0"?>',
    '<SOAP-ENV:Envelope ',
    'xmlns:SOAP-ENV="http://schemas.xmlsoap.org/soap/envelope/">',
    '<SOAP-ENV:Body><DiscoverResponse ',
    'xmlns="urn:schemas-microsoft-com:xml-analysis"><return>',
    '<root xmlns="urn:schemas-microsoft-com:xml-analysis:rowset" ',
    'xmlns:xsd="http://www.w3.org/2001/XMLSchema" ',
    'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ',
    'xmlns:sql="urn:schemas-microsoft-com:xml-sql">',
    '<xsd:schema><xsd:complexType name="row"><xsd:sequence>',
    fieldSchema,
    '</xsd:sequence></xsd:complexType></xsd:schema>',
    rowData,
    '</root></return></DiscoverResponse></SOAP-ENV:Body>',
    '</SOAP-ENV:Envelope>'
  ].join('')
}

function escapeXmlFixture(value: string | number | boolean): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

describe('@xpert-ai/plugin-xmla', () => {
  it('exports aligned database plugin metadata', () => {
    expect(plugin.meta).toMatchObject({
      name: '@xpert-ai/plugin-xmla',
      version: JSON.parse(readFileSync(__dirname + '/../../package.json', 'utf8')).version,
      level: 'organization',
      category: 'database'
    })
  })

  it('registers the legacy XMLA strategy and configuration', async () => {
    expect(Reflect.getMetadata(DATASOURCE_STRATEGY, XmlaDataSourceStrategy)).toBe(XMLA_TYPE)

    await expect(new XmlaDataSourceStrategy().configurationSchema()).resolves.toMatchObject({
      required: ['host', 'port', 'path'],
      secret: ['password'],
      properties: {
        query_timeout: {
          minimum: 1
        },
        disable_reject_cert: {
          default: false
        }
      }
    })
  })

  it('builds the legacy URL and authentication settings', () => {
    const client = new FakeXmlaHttpClient(() => httpResponse(''))
    const runner = createRunner(client)

    expect(runner.url).toBe('https://bw.example.com:443/sap/bw/xml/soap/xmla')
    expect(runner.syntax).toBe('mdx')
    expect(runner.protocol).toBe('xmla')
    expect(runner.getAuth()).toEqual({
      username: 'analyst',
      password: 'secret'
    })
  })

  it('escapes metadata values when constructing a Discover envelope', () => {
    const envelope = buildXmlaDiscoverEnvelope('MDSCHEMA_CUBES', {
      properties: {
        DataSourceInfo: 'SAP & BW'
      },
      restrictions: {
        CATALOG_NAME: 'Finance <Global>',
        CUBE_NAME: 'P&L'
      }
    })

    expect(envelope).toContain('<DataSourceInfo>SAP &amp; BW</DataSourceInfo>')
    expect(envelope).toContain('<CATALOG_NAME>Finance &lt;Global&gt;</CATALOG_NAME>')
    expect(envelope).toContain('<CUBE_NAME>P&amp;L</CUBE_NAME>')
  })

  it('rejects XMLA responses containing a DOCTYPE declaration', () => {
    expect(() => parseXmlaRowset('<!DOCTYPE root><root/>')).toThrow('must not contain a DOCTYPE')
  })

  it('accepts recoverable SAP BW schema warnings for adjacent attributes', () => {
    const payload = rowsetResponse(
      [{ name: 'DESCRIPTION', nullable: true }],
      [{ DESCRIPTION: '资产负债表利润表POC(DEMO)' }]
    ).replace('name="DESCRIPTION" type=', 'name="DESCRIPTION"type=')

    expect(parseXmlaRowset(payload)).toMatchObject({
      fields: [expect.objectContaining({ name: 'DESCRIPTION' })],
      rows: [{ DESCRIPTION: '资产负债表利润表POC(DEMO)' }]
    })
  })

  it('still rejects XMLA parser errors', () => {
    expect(() => parseXmlaRowset('<root><x name="DESCRIPTION"!/></root>')).toThrow(
      'Invalid XMLA response (error)'
    )
  })

  it('authenticates once, reuses cookies, and returns the raw SOAP response', async () => {
    const client = new FakeXmlaHttpClient((_call, index) =>
      index === 0 ? httpResponse('', 200, ['SESSION=abc']) : httpResponse('<xmla>result</xmla>')
    )
    const runner = createRunner(client)

    const result = await runner.runQuery('<Execute/>', {
      headers: {
        'Accept-Language': 'zh-CN'
      }
    })

    expect(result.data).toBe('<xmla>result</xmla>')
    expect(client.calls).toHaveLength(2)
    expect(client.calls[0]).toMatchObject({
      body: '',
      config: {
        auth: {
          username: 'analyst',
          password: 'secret'
        }
      }
    })
    expect(client.calls[1]).toMatchObject({
      body: '<Execute/>',
      config: {
        headers: {
          Cookie: ['SESSION=abc'],
          'Accept-Language': 'zh-CN'
        },
        auth: undefined
      }
    })
    expect(client.calls[1].config.httpsAgent).toBeDefined()
  })

  it('retries a 401 once with basic authentication', async () => {
    const client = new FakeXmlaHttpClient((_call, index) => {
      if (index === 1) {
        throw new AxiosError('Unauthorized', 'ERR_BAD_REQUEST', undefined, undefined, httpResponse('unauthorized', 401))
      }
      return index === 2 ? httpResponse('<xmla>retried</xmla>', 200, ['SESSION=new']) : httpResponse('')
    })
    const runner = createRunner(client)

    await expect(runner.runQuery('<Execute/>')).resolves.toMatchObject({
      data: '<xmla>retried</xmla>'
    })
    expect(client.calls).toHaveLength(3)
    expect(client.calls[2].config.auth).toEqual({
      username: 'analyst',
      password: 'secret'
    })
  })

  it('propagates non-authentication HTTP errors', async () => {
    const client = new FakeXmlaHttpClient((_call, index) => {
      if (index === 1) {
        throw new Error('XMLA server unavailable')
      }
      return httpResponse('')
    })
    const runner = createRunner(client)

    await expect(runner.runQuery('<Execute/>')).rejects.toThrow('XMLA server unavailable')
  })

  it('clears the authentication cookie during teardown', async () => {
    const client = new FakeXmlaHttpClient((_call, index) =>
      index === 0 || index === 2 ? httpResponse('', 200, [`SESSION=${index}`]) : httpResponse('<xmla/>')
    )
    const runner = createRunner(client)

    await runner.runQuery('<Execute/>')
    await runner.teardown()
    await runner.runQuery('<Execute/>')

    expect(client.calls.filter(({ body }) => body === '')).toHaveLength(2)
  })

  it('discovers and maps XMLA catalogs', async () => {
    const client = new FakeXmlaHttpClient((_call, index) =>
      index === 0
        ? httpResponse('', 200, ['SESSION=metadata'])
        : httpResponse(
            rowsetResponse(
              [
                { name: 'CATALOG_NAME' },
                { name: 'SCHEMA_NAME', nullable: true },
                { name: 'DESCRIPTION', nullable: true }
              ],
              [
                {
                  CATALOG_NAME: 'FoodMart',
                  SCHEMA_NAME: 'FoodMart',
                  DESCRIPTION: 'FoodMart demo'
                }
              ]
            )
          )
    )
    const runner = createRunner(client)

    await expect(runner.getCatalogs()).resolves.toEqual([
      {
        catalog: 'FoodMart',
        schema: 'FoodMart',
        name: 'FoodMart',
        label: 'FoodMart demo',
        type: 'FoodMart'
      }
    ])
    expect(client.calls[1].body).toContain('<RequestType>DBSCHEMA_CATALOGS</RequestType>')
    expect(client.calls[1].body).toContain('<DataSourceInfo>SAP BW</DataSourceInfo>')
  })

  it('discovers cubes and detailed dimension and measure columns', async () => {
    const client = new FakeXmlaHttpClient(({ body }) => {
      if (!body) {
        return httpResponse('', 200, ['SESSION=schema'])
      }
      if (body.includes('MDSCHEMA_CUBES')) {
        return httpResponse(
          rowsetResponse(
            [
              { name: 'CATALOG_NAME' },
              { name: 'SCHEMA_NAME', nullable: true },
              { name: 'CUBE_NAME' },
              { name: 'CUBE_CAPTION', nullable: true },
              { name: 'CUBE_TYPE' }
            ],
            [
              {
                CATALOG_NAME: 'FoodMart',
                SCHEMA_NAME: 'FoodMart',
                CUBE_NAME: 'Sales',
                CUBE_CAPTION: 'Retail sales',
                CUBE_TYPE: 'CUBE'
              }
            ]
          )
        )
      }
      if (body.includes('MDSCHEMA_DIMENSIONS')) {
        return httpResponse(
          rowsetResponse(
            [
              { name: 'DIMENSION_NAME' },
              { name: 'DIMENSION_UNIQUE_NAME' },
              { name: 'DIMENSION_CAPTION' },
              { name: 'DIMENSION_ORDINAL', type: 'xsd:unsignedInt' },
              { name: 'DIMENSION_TYPE', type: 'xsd:short' }
            ],
            [
              {
                DIMENSION_NAME: 'Measures',
                DIMENSION_UNIQUE_NAME: '[Measures]',
                DIMENSION_CAPTION: 'Measures',
                DIMENSION_ORDINAL: 0,
                DIMENSION_TYPE: 2
              },
              {
                DIMENSION_NAME: 'Store',
                DIMENSION_UNIQUE_NAME: '[Store]',
                DIMENSION_CAPTION: 'Store',
                DIMENSION_ORDINAL: 1,
                DIMENSION_TYPE: 3
              }
            ]
          )
        )
      }
      if (body.includes('MDSCHEMA_MEASURES')) {
        return httpResponse(
          rowsetResponse(
            [
              { name: 'MEASURE_NAME' },
              { name: 'MEASURE_UNIQUE_NAME' },
              { name: 'MEASURE_CAPTION' },
              { name: 'DATA_TYPE', type: 'xsd:unsignedShort' }
            ],
            [
              {
                MEASURE_NAME: 'Unit Sales',
                MEASURE_UNIQUE_NAME: '[Measures].[Unit Sales]',
                MEASURE_CAPTION: 'Unit Sales',
                DATA_TYPE: 5
              }
            ]
          )
        )
      }
      throw new Error(`Unexpected XMLA request: ${body}`)
    })
    const runner = createRunner(client)

    await expect(runner.getSchema('FoodMart', 'Sales')).resolves.toEqual([
      {
        catalog: 'FoodMart',
        schema: 'FoodMart',
        name: 'FoodMart',
        tables: [
          {
            schema: 'FoodMart',
            name: 'Sales',
            label: 'Retail sales',
            columns: [
              expect.objectContaining({
                name: '[Store]',
                type: 'string',
                dataType: 'MDX_DIMENSION'
              }),
              expect.objectContaining({
                name: '[Measures].[Unit Sales]',
                type: 'number',
                dataType: '5'
              })
            ]
          }
        ]
      }
    ])
    const requestBodies = client.calls.map(({ body }) => body).join('\n')
    expect(requestBodies).toContain('<CATALOG_NAME>FoodMart</CATALOG_NAME>')
    expect(requestBodies).toContain('<CUBE_NAME>Sales</CUBE_NAME>')
  })

  it('discovers a SAP BW cube with hierarchy, level, properties, measures and variables', async () => {
    const responses: Array<[string, XmlaFixtureField[], XmlaFixtureRow[]]> = [
      [
        'MDSCHEMA_CUBES',
        [{ name: 'CATALOG_NAME' }, { name: 'CUBE_NAME' }, { name: 'CUBE_CAPTION' }],
        [{ CATALOG_NAME: '$BWCATALOG', CUBE_NAME: 'ZSD_SALES_Q01', CUBE_CAPTION: '销售分析' }]
      ],
      [
        'MDSCHEMA_DIMENSIONS',
        [
          { name: 'DIMENSION_NAME' },
          { name: 'DIMENSION_UNIQUE_NAME' },
          { name: 'DIMENSION_CAPTION' },
          { name: 'DIMENSION_TYPE', type: 'xsd:short' }
        ],
        [
          {
            DIMENSION_NAME: 'Measures',
            DIMENSION_UNIQUE_NAME: '[Measures]',
            DIMENSION_CAPTION: 'Measures',
            DIMENSION_TYPE: 2
          },
          {
            DIMENSION_NAME: '0FISCPER',
            DIMENSION_UNIQUE_NAME: '[0FISCPER]',
            DIMENSION_CAPTION: 'Fiscal period',
            DIMENSION_TYPE: 1
          }
        ]
      ],
      [
        'MDSCHEMA_HIERARCHIES',
        [
          { name: 'DIMENSION_UNIQUE_NAME' },
          { name: 'HIERARCHY_NAME' },
          { name: 'HIERARCHY_UNIQUE_NAME' },
          { name: 'HIERARCHY_CAPTION' }
        ],
        [
          {
            DIMENSION_UNIQUE_NAME: '[0FISCPER]',
            HIERARCHY_NAME: '0FISCPER',
            HIERARCHY_UNIQUE_NAME: '[0FISCPER].[0FISCPER]',
            HIERARCHY_CAPTION: 'Fiscal period'
          }
        ]
      ],
      [
        'MDSCHEMA_LEVELS',
        [
          { name: 'HIERARCHY_UNIQUE_NAME' },
          { name: 'LEVEL_NAME' },
          { name: 'LEVEL_UNIQUE_NAME' },
          { name: 'LEVEL_CAPTION' },
          { name: 'LEVEL_NUMBER', type: 'xsd:unsignedInt' }
        ],
        [
          {
            HIERARCHY_UNIQUE_NAME: '[0FISCPER].[0FISCPER]',
            LEVEL_NAME: 'FISCPER',
            LEVEL_UNIQUE_NAME: '[0FISCPER].[0FISCPER].[FISCPER]',
            LEVEL_CAPTION: 'Fiscal period',
            LEVEL_NUMBER: 1
          }
        ]
      ],
      [
        'MDSCHEMA_MEASURES',
        [
          { name: 'MEASURE_NAME' },
          { name: 'MEASURE_UNIQUE_NAME' },
          { name: 'MEASURE_CAPTION' },
          { name: 'DATA_TYPE', type: 'xsd:unsignedShort' },
          { name: 'MEASURE_IS_VISIBLE', type: 'xsd:boolean' },
          { name: 'MEASURE_UNITS' },
          { name: 'MEASURE_CURRENCY' },
          { name: 'DEFAULT_FORMAT_STRING' }
        ],
        [
          {
            MEASURE_NAME: 'NET_VALUE',
            MEASURE_UNIQUE_NAME: '[Measures].[NET_VALUE]',
            MEASURE_CAPTION: 'Net value',
            DATA_TYPE: 5,
            MEASURE_IS_VISIBLE: true,
            MEASURE_UNITS: 'CURR',
            MEASURE_CURRENCY: 'CNY',
            DEFAULT_FORMAT_STRING: '#,##0.00'
          }
        ]
      ],
      [
        'MDSCHEMA_PROPERTIES',
        [
          { name: 'PROPERTY_NAME' },
          { name: 'PROPERTY_UNIQUE_NAME' },
          { name: 'HIERARCHY_UNIQUE_NAME' },
          { name: 'LEVEL_UNIQUE_NAME' },
          { name: 'DATA_TYPE' }
        ],
        [
          {
            PROPERTY_NAME: 'KEY',
            PROPERTY_UNIQUE_NAME: '[0FISCPER].[KEY]',
            HIERARCHY_UNIQUE_NAME: '[0FISCPER].[0FISCPER]',
            LEVEL_UNIQUE_NAME: '[0FISCPER].[0FISCPER].[FISCPER]',
            DATA_TYPE: 'string'
          }
        ]
      ],
      [
        'MDSCHEMA_SAP_VARIABLES',
        [
          { name: 'VARIABLE_NAME' },
          { name: 'VARIABLE_CAPTION' },
          { name: 'VARIABLE_TYPE', type: 'xsd:unsignedShort' },
          { name: 'VARIABLE_SELECTION_TYPE', type: 'xsd:unsignedShort' },
          { name: 'VARIABLE_ENTRY_TYPE', type: 'xsd:unsignedShort' },
          { name: 'REFERENCE_DIMENSION' },
          { name: 'REFERENCE_HIERARCHY' },
          { name: 'DEFAULT_LOW', nullable: true }
        ],
        [
          {
            VARIABLE_NAME: '[OP_FISCPER]',
            VARIABLE_CAPTION: 'Fiscal period',
            VARIABLE_TYPE: 1,
            VARIABLE_SELECTION_TYPE: 1,
            VARIABLE_ENTRY_TYPE: 1,
            REFERENCE_DIMENSION: '[0FISCPER]',
            REFERENCE_HIERARCHY: '[0FISCPER].[0FISCPER]',
            DEFAULT_LOW: null
          }
        ]
      ]
    ]
    const client = new FakeXmlaHttpClient(({ body }) => {
      if (!body) return httpResponse('', 200, ['SESSION=sap-metadata'])
      const response = responses.find(([requestType]) => body.includes(requestType))
      if (!response) throw new Error(`Unexpected XMLA request: ${body}`)
      return httpResponse(rowsetResponse(response[1], response[2]))
    })
    const runner = createRunner(client)

    const result = await runner.queryCapability({
      capability: 'xmla.metadata',
      operation: 'discover',
      payload: { catalog: '$BWCATALOG', cube: 'ZSD_SALES_Q01' }
    })

    expect(result.warnings).toEqual([])
    expect(result.catalogs[0].cubes[0]).toMatchObject({
      uniqueName: 'ZSD_SALES_Q01',
      measures: [
        {
          uniqueName: '[Measures].[NET_VALUE]',
          unit: 'CURR',
          currency: 'CNY',
          visible: true,
          formatString: '#,##0.00'
        }
      ],
      dimensions: [
        {
          uniqueName: '[0FISCPER]',
          hierarchies: [
            {
              uniqueName: '[0FISCPER].[0FISCPER]',
              levels: [
                {
                  uniqueName: '[0FISCPER].[0FISCPER].[FISCPER]',
                  memberProperties: [{ uniqueName: '[0FISCPER].[KEY]' }]
                }
              ]
            }
          ]
        }
      ],
      variables: [
        {
          uniqueName: '[OP_FISCPER]',
          variableType: 'member',
          selectionType: 'value',
          mandatory: true,
          initialValueAllowed: true,
          valueHelp: {
            dimensionUniqueName: '[0FISCPER]',
            hierarchyUniqueName: '[0FISCPER].[0FISCPER]'
          }
        }
      ]
    })
  })

  it('rejects capability operations that are not owned by the XMLA adapter', async () => {
    const runner = createRunner(new FakeXmlaHttpClient(() => httpResponse('')))

    await expect(
      runner.queryCapability({ capability: 'database.admin', operation: 'drop', payload: {} })
    ).rejects.toThrow('Unsupported XMLA data-source capability')
  })

  it('describes a tabular MDX result from its XMLA rowset schema', async () => {
    const client = new FakeXmlaHttpClient((_call, index) =>
      index === 0
        ? httpResponse('', 200, ['SESSION=describe'])
        : httpResponse(
            rowsetResponse(
              [
                { name: 'Store', type: 'xsd:string' },
                { name: 'Unit Sales', type: 'xsd:double' }
              ],
              []
            )
          )
    )
    const runner = createRunner(client)

    await expect(
      runner.describe('FoodMart', 'SELECT {[Measures].[Unit Sales]} ON COLUMNS FROM [Sales]')
    ).resolves.toEqual({
      columns: [
        expect.objectContaining({ name: 'Store', type: 'string' }),
        expect.objectContaining({ name: 'Unit Sales', type: 'number' })
      ]
    })
    expect(client.calls[1].body).toContain('<Execute ')
    expect(client.calls[1].body).toContain('<Catalog>FoodMart</Catalog>')
  })

  it('surfaces XMLA SOAP faults with the provider code and detail', async () => {
    const client = new FakeXmlaHttpClient((_call, index) =>
      index === 0
        ? httpResponse('', 200, ['SESSION=fault'])
        : httpResponse(
            [
              '<SOAP-ENV:Envelope ',
              'xmlns:SOAP-ENV="http://schemas.xmlsoap.org/soap/envelope/">',
              '<SOAP-ENV:Body><SOAP-ENV:Fault>',
              '<faultcode>XMLA:BadCatalog</faultcode>',
              '<faultstring>Catalog was not found</faultstring>',
              '<detail><Error Description="Unknown catalog"/></detail>',
              '</SOAP-ENV:Fault></SOAP-ENV:Body></SOAP-ENV:Envelope>'
            ].join('')
          )
    )
    const runner = createRunner(client)

    const result = runner.getCatalogs()
    await expect(result).rejects.toThrow('Catalog was not found')
    await expect(result).rejects.toBeInstanceOf(XmlaSoapFaultError)
  })
})

describe('XMLA variable discovery and provider diagnostics', () => {
  it('excludes provider credentials and oversized diagnostics from discovery errors', () => {
    expect(() =>
      parseXmlaRowset(
        '<Envelope><Body><Fault><faultstring>Missing period</faultstring><detail>' +
          '<Error Description="access_token=example"/><Error Description="User ID=sample"/>' +
          '<Error Description="' +
          'x'.repeat(2049) +
          '"/></detail></Fault></Body></Envelope>'
      )
    ).toThrow(/^Missing period$/)
  })
  const payload = { catalog: 'BW', cube: 'INV' }
  const query = { capability: 'xmla.metadata', operation: 'discover', payload }
  const fixture = (problem?: Error) => {
    const runner = createRunner(new FakeXmlaHttpClient(() => httpResponse('')))
    const discover = jest.spyOn(runner, 'discover').mockImplementation(async (type) => {
      if (type === 'MDSCHEMA_SAP_VARIABLES' && problem) throw problem
      if (type === 'MDSCHEMA_CUBES') return { fields: [], rows: [{ CATALOG_NAME: 'BW', CUBE_NAME: 'INV' }] }
      return { fields: [], rows: [] }
    })
    return { runner, discover }
  }
  it.each([
    undefined,
    new XmlaSoapFaultError('Unsupported rowset', '404', ['MDSCHEMA_SAP_VARIABLES not found']),
    new Error('timeout'),
    new XmlaSoapFaultError('Denied', '403', ['MDSCHEMA_SAP_VARIABLES access denied'])
  ])('uses only the XMLA variable rowset for the selected cube %#', async (error) => {
    const { runner, discover } = fixture(error)
    const result = await runner.queryCapability(query)
    expect(discover).toHaveBeenCalledWith(
      'MDSCHEMA_SAP_VARIABLES',
      expect.objectContaining({ restrictions: { CATALOG_NAME: 'BW', CUBE_NAME: 'INV' } })
    )
    expect(discover).not.toHaveBeenCalledWith('SAP_VARIABLES', expect.anything())
    expect(result.warnings.map((w) => w.code)).toEqual(error ? ['SAP_VARIABLES_UNAVAILABLE'] : [])
  })
})
