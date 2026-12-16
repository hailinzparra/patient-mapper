import { Utils } from './utils.js'
import { ApiBase, ApiSettings, BaseClinicalNotesContext } from './base.js'
import { Patient } from './clinical.js'

// ==========================================
// RSUD SOEDIRAN (TECHNO) DRIVER CLASS
// ==========================================
class ApiWonogiriClass extends ApiBase {
    constructor() {
        super({
            HID: 2,
            NAME: 'RSUD Soediran (Techno)',
            SYSTEM_NAME: 'SoediranTechno',
            DOMAINS: [
                'http://192.168.13.4',
            ],
            PATHS: {
                HOME: '/tester/simrs/index.php/',
                BASE: '/tester/simrs/index.php',
            },
            DATABASE: WONOGIRI_DATABASE,
            SETTINGS: new ApiSettings({
                patients: {
                    canRefresh: true,
                    canOpenDetails: true,
                    canAddServices: false,
                    canVerify: false,
                },
                notes: {
                    canCreate: false,
                    canRead: false,
                    canUpdate: false,
                    canDelete: false,
                },
            }),
        })
    }

    async apiRequest(url, session, options = {}) {
        const headers = {
            'Accept': 'application/json, text/javascript, */*; q=0.01',
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            ...options.headers,
        }

        let response
        try {
            response = await fetch(url, {
                method: 'POST',
                credentials: 'include',
                ...options,
                headers,
            })
        } catch (err) {
            throw new Error('Connection failed: Please check your intranet or site permissions.')
        }

        if (!response.ok) {
            throw new Error(`HTTP Error ${response.status}`)
        }

        let result
        try {
            result = await response.json()
        } catch (json_err) {
            throw new Error('The server returned an invalid data format.')
        }

        // DataTables returns { draw, recordsTotal, recordsFiltered, data }
        if (!result || !Array.isArray(result.data)) {
            throw new Error('Session expired or invalid DataTables response.')
        }

        return result
    }

    async getSession(targetDomain, api, store) {
        const match_pattern = `${targetDomain}/*`
        const all_tabs = await api.tabs.query({ url: match_pattern })
        const target_tab = all_tabs[0]

        if (!target_tab || !target_tab.id) throw new Error('Portal tab not found.')

        store.temp.activeTargetTabId = target_tab.id

        const injection_results = await api.scripting.executeScript({
            target: { tabId: target_tab.id },
            func: () => {
                const url_params = new URLSearchParams(window.location.search)
                return {
                    nav_token: url_params.get('n'),
                }
            },
        })

        const result = injection_results?.[0]?.result
        if (!result || !result.nav_token) {
            throw new Error('Session token (?n=...) not found in active SIMRS tab.')
        }

        return {
            navToken: result.nav_token,
        }
    }

    async syncUserData(targetDomain, session) {
        // DataTables row items expose `updated_by` (e.g., "dokter1") if needed later,
        // or you can scrape the top navbar profile via scripting in getSession().
        return {
            username: 'simrs_user',
            displayName: 'RSUD Wonogiri User',
            userId: null,
            staffId: null,
        }
    }

    getWardEndpoint(ward_type) {
        // Adjust endpoints if IGD / Rawat Jalan use different DataTables controllers
        switch (ward_type) {
            case 'er':
                return '/pelayanan/pelayanan_igd/ajax_datatables/pelayanan'
            case 'out':
                return '/pelayanan/pelayanan_rajal/ajax_datatables/pelayanan'
            case 'in':
            default:
                return '/pelayanan/pelayanan_ranap/ajax_datatables/pelayanan'
        }
    }

    async handleFetch(hid, targetDomain, payload, docGroups, roomGroups, session, onProgress) {
        const results = []
        const query_list = this.buildFinalQueryList(docGroups, roomGroups, payload.wardType)
        const payload_manager = new WonogiriRequestPayload(payload, this.SYSTEM_NAME)

        for (let i = 0; i < query_list.length; i++) {
            const q = query_list[i]
            const detail_path = this.getWardEndpoint(q.ward)

            payload_manager.reset()
            payload_manager.update({
                dpjp_id: q.doc,
                lokasi_id: q.room,
                search_value: payload.mrn || payload.name || '',
            })

            const url = `${targetDomain}${this.PATHS.BASE}${detail_path}?n=${session.navToken}`

            try {
                const result = await this.apiRequest(url, session, {
                    method: 'POST',
                    body: payload_manager.toFormBody(),
                })

                let raw_items = result.data || []

                // Client-side filter fallback if server ignores custom doctor/room column search
                if (q.doc) {
                    raw_items = raw_items.filter(item => String(item.dpjp_id) === String(q.doc))
                }
                if (q.room) {
                    raw_items = raw_items.filter(item => String(item.lokasi_akhir_id) === String(q.room))
                }

                const new_patients = raw_items.map(item => this.createPatientFromApiItem(item, hid))
                results.push(...new_patients)

                if (typeof onProgress === 'function') {
                    onProgress({ index: i, status: 'success', data: new_patients })
                }
            } catch (err) {
                console.warn(`Search ${i + 1} failed:`, err.message)
                if (typeof onProgress === 'function') {
                    onProgress({ index: i, status: 'error', error: err.message })
                }
            }

            if (i < query_list.length - 1) {
                const delay = Utils.randomRange(200, 500)
                await Utils.sleep(delay)
            }
        }

        return results
    }

    async fetchPatientStatus(targetDomain, session, mrn, recId) {
        const payload_manager = new WonogiriRequestPayload({}, this.SYSTEM_NAME)
        payload_manager.update({
            search_value: mrn,
            length: 10,
        })

        const url = `${targetDomain}${this.PATHS.BASE}/pelayanan/pelayanan_ranap/ajax_datatables/pelayanan?n=${session.navToken}`

        try {
            const result = await this.apiRequest(url, session, {
                method: 'POST',
                body: payload_manager.toFormBody(),
            })

            const my_visit = (result.data || []).find(item => String(item.pelayanan_id) === String(recId))

            if (my_visit) {
                const bed_display = [my_visit.kamar_nm, my_visit.kamar_no]
                    .filter(Boolean)
                    .join(' / ') || null

                return {
                    dx: null, // Not exposed in list view payload
                    bedName: bed_display,
                    docId: Utils.getValidValue(my_visit.dpjp_id, null),
                    admDate: Utils.getValidValue(my_visit.masuk_rs_tgl, null),
                    disDate: Utils.getValidValue(my_visit.keluar_rs_tgl, null),
                    isStillActive: my_visit.keluar_rs_st === '0' && !my_visit.keluar_rs_tgl,
                }
            }

            return {
                dx: null,
                bedName: null,
                docId: null,
                admDate: null,
                disDate: new Date().toISOString(),
                isStillActive: false,
            }
        } catch (err) {
            console.error(`Failed to fetch latest status for MRN ${mrn}:`, err.message)
            throw err
        }
    }

    getWardTypeList(wardType) {
        switch (wardType) {
            case 'er':
                return ['er']
            case 'in':
                return ['in']
            case 'out':
                return ['out']
            case 'erin':
                return ['er', 'in']
            case 'erout':
                return ['er', 'out']
            case 'inout':
                return ['in', 'out']
            case '':
            default:
                return ['in']
        }
    }

    createPatientFromApiItem(item, hid) {
        const v = Utils.getValidValue

        // Infer gender from salutation (`sebutan_id`: "Tn" / "An" / "By" vs "Ny" / "Nn" / "Sdri")
        const salutation = String(item?.sebutan_id || '').toLowerCase()
        const gender = ['tn', 'sdr'].includes(salutation)
            ? Patient.MALE
            : ['ny', 'nn', 'sdri'].includes(salutation)
                ? Patient.FEMALE
                : null

        // Calculate approximate DOB from umur_thn, umur_bln, umur_hari
        const dob = this._estimateDobFromAge(item?.umur_thn, item?.umur_bln, item?.umur_hari)

        // Combine room & bed: e.g. "K1-03 (K1-3B)" or fallback to antrean_no
        const bed_name = item?.kamar_nm
            ? (item.kamar_no ? `${item.kamar_nm} (${item.kamar_no})` : item.kamar_nm)
            : v(item?.antrean_no, null)

        return new Patient({
            hid: hid,
            recId: v(item?.pelayanan_id, null),
            mrn: v(item?.rm_no, null),
            name: v(item?.pasien_nm, null),
            dob: dob,
            gender: gender,
            dx: null,
            roomId: v(item?.lokasi_akhir_id, null),
            bedName: bed_name,
            docId: v(item?.dpjp_id, null),
            admDate: v(item?.masuk_rs_tgl, null),
            disDate: v(item?.keluar_rs_tgl, null),
        })
    }

    _estimateDobFromAge(years, months, days) {
        if (years === null && months === null && days === null) return null
        const now = new Date()
        now.setFullYear(now.getFullYear() - (parseInt(years) || 0))
        now.setMonth(now.getMonth() - (parseInt(months) || 0))
        now.setDate(now.getDate() - (parseInt(days) || 0))
        return now.toISOString().split('T')[0]
    }

    clinicalNotesContext(targetDomain, session) {
        return new BaseClinicalNotesContext(this, targetDomain, session)
    }
}

class WonogiriRequestPayload {
    #initial_state = {}

    static COLUMNS = [
        { data: 'pelayanan_id', orderable: false },
        { data: 'pelayanan_id', orderable: true },
        { data: 'masuk_rs_tgl', orderable: true },
        { data: 'registrasi_id', orderable: true },
        { data: 'rm_no', orderable: true },
        { data: 'pelayanan_id', orderable: true },
        { data: 'penjamin_nm', orderable: true },
        { data: 'lokasi_pelayanan_akhir_nm', orderable: true },
        { data: 'kelas_pelayanan_hak_nm', orderable: true },
        { data: 'kelas_pelayanan_layanan_nm', orderable: true },
        { data: 'dokter_nm', orderable: false },
        { data: 'ppa', orderable: true },
        { data: 'sep_no', orderable: true },
        { data: 'pelayanan_id', orderable: true },
        { data: 'tindaklanjut_cd', orderable: false },
        { data: 'lama_rawat_hari', orderable: false },
        { data: 'pelayanan_id', orderable: true },
    ]

    constructor(p = {}, system_name = 'Wonogiri') {
        const s = p[system_name]
        const v = Utils.getValidValue

        this.raw = {
            draw: 1,
            start: 0,
            length: parseInt(v(s?.limit, 30)),
            order_col: 2,
            order_dir: 'desc',
            search_value: v(p.mrn, null) || v(p.name, '') || '',
            dpjp_id: null,
            lokasi_id: null,
        }
        this.#initial_state = { ...this.raw }
    }

    update(fields = {}) {
        Object.assign(this.raw, fields)
        return this
    }

    reset() {
        this.raw = { ...this.#initial_state }
        return this
    }

    toFormBody() {
        const params = new URLSearchParams()
        params.append('draw', String(this.raw.draw))

        WonogiriRequestPayload.COLUMNS.forEach((col, idx) => {
            params.append(`columns[${idx}][data]`, col.data)
            params.append(`columns[${idx}][name]`, '')
            params.append(`columns[${idx}][searchable]`, 'true')
            params.append(`columns[${idx}][orderable]`, String(col.orderable))
            params.append(`columns[${idx}][search][value]`, '')
            params.append(`columns[${idx}][search][regex]`, 'false')
        })

        params.append('order[0][column]', String(this.raw.order_col))
        params.append('order[0][dir]', this.raw.order_dir)
        params.append('start', String(this.raw.start))
        params.append('length', String(this.raw.length))
        params.append('search[value]', this.raw.search_value)
        params.append('search[regex]', 'false')

        return params.toString()
    }
}

export const WONOGIRI_DATABASE = {
    doctorDatabase: [
        { name: 'dr. Gregory House, Sp.B', id: '000000000745' },
    ],
    roomDatabase: [
        { name: 'Poli Bedah', id: '01.01' },
        { name: 'Bangsal Aster 2', id: '02.03' },
    ],
    templates: [
        {
            id: 'all-ranap',
            name: 'Semua Rawat Inap',
            docs: [],
            rooms: [],
            wardType: 'in',
        },
        {
            id: 'bedah',
            name: 'Bedah Umum',
            docs: ['000000000745'],
            rooms: [],
            wardType: 'in',
        },
    ],
    wardOptions: [
        { value: 'in', text: 'Inpatient' },
        { value: 'er', text: 'ER' },
        { value: 'out', text: 'Outpatient' },
    ],
}

export const ApiWonogiriDriver = new ApiWonogiriClass()
