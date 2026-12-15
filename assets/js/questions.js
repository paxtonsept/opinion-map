// The questions, grouped by topic, in the order they appear in the picker.
//
//   code     the question's id in the published data (tile attributes and CSV columns are named
//            "<period>-<code>-estimate", "<period>-<code>-estimate_se", ...)
//   text     the question as shown to visitors
//   support  which side SUPPORTING / AGREEING is: 'liberal' or 'conservative'. This decides which
//            way the colour scale runs (purple = the liberal answer, orange = the conservative one).
//   invert   true when the published number is the share giving the OPPOSITE answer to the text,
//            so the site shows 100 minus it. See audit/REPORT.md.
//   note     optional short caveat shown under the question and beside the map legend
//   periods  optional: show this entry only for these periods (named by end year). Used where the
//            published numbers for different periods come from differently worded survey questions,
//            so each period is shown under the question that was actually asked.
//   id       optional: a unique name for the entry when two entries read the same data column
//            (defaults to the code). The page address carries this as "questioncode".
//
// Every entry was checked against the original survey wording and against the data itself
// (npm run audit). Corrections made to the original site's list are marked "CORRECTED".

import { AVAILABILITY } from './availability.js';

export const TOPICS = [
    {
        title: "Police and Criminal Justice",
        questions: [
            { code: "cces2016_mandatoryminsentences", text: "Do you support or oppose eliminating mandatory minimum sentences for non-violent drug offenders?", support: "liberal" },
            { code: "cces2016_bodycameras", text: "Do you support or oppose requiring police officers to wear body cameras that record all of their activities while on duty?", support: "liberal" },
            { code: "cces2016_increasepolice", text: "Do you support or oppose increasing the number of police on the street by 10 percent, even if it means fewer funds for other public services?", support: "conservative" },
            { code: "cces2020_chokeholds", text: "Do you support or oppose banning the use of chokeholds by police?", support: "liberal" },
            { code: "cces2020_nationalregistrypolice", text: "Do you support or oppose creating a national registry of police who have been investigated for or disciplined for misconduct?", support: "liberal" },
            { code: "cces2020_suepolice", text: "Do you support or oppose allowing individuals or their families to sue a police officer for damages if the officer is found to have recklessly disregarded the individual’s rights?", support: "liberal" },
        ],
    },
    {
        title: "Drugs",
        questions: [
            { code: "issue_legmarijuana", text: "Do you agree or disagree with the policy of legalizing marijuana?", support: "liberal" },
        ],
    },
    {
        title: "Education",
        questions: [
            { code: "naes2004_schoolvouchers", text: "Do you agree or disagree with providing tax-funded vouchers to be used for private or religious schools?", support: "conservative" },
            { code: "ten_commandments", text: "Do you agree or disagree with allowing the display of the Ten Commandments in public schools and courthouses?", support: "conservative" },
            { code: "college_debt", text: "Do you agree or disagree with the policy of ensuring that all students can graduate from state colleges debt free?", support: "liberal" },
        ],
    },
    {
        title: "Energy and Environment",
        questions: [
            { code: "cces2014_regulateco2", text: "Do you support or oppose giving the Environmental Protection Agency power to regulate carbon dioxide emissions?", support: "liberal" },
            { code: "cces2014_staterps", text: "Do you support or oppose requiring that each state use a minimum amount of renewable fuels (wind, solar, and hydroelectric) in the generation of electricity even if electricity prices increase a little?", support: "liberal" },
            { code: "cap_carbon", text: "Do you agree or disagree with the policy of capping carbon emissions to combat climate change?", support: "liberal" },
            { code: "cces2014_raisefuelefficiency", text: "Do you support or oppose raising the average fuel efficiency for all cars and trucks in the US from 40 miles per gallon to 54.5 miles per gallon by 2025?", support: "liberal" },
            { code: "cces2014_caaenforcement", text: "Do you support or oppose raising the Environmental Protection Agency enforcement of the Clean Air Act and Clean Water Act even if it costs U.S. jobs?", support: "liberal" },
            { code: "cces2022_boostfossilfuels", text: "Do you support or oppose increasing fossil fuel production in the U.S.?", support: "conservative" },
            { code: "cces2023_haltnewgas", text: "Do you support or oppose halting new oil and gas leases on federal lands?", support: "liberal" },
            { code: "cces2024_gasstoves", text: "Do you support or oppose preventing the government from banning gas stoves?", support: "conservative" },
        ],
    },
    {
        title: "Gun Control",
        questions: [
            { code: "naes2004_assaultweapons", text: "Do you support or oppose banning assault rifles?", support: "liberal" },
            { code: "cces2013_concealedpermit", text: "Do you support or oppose making it easier for people to obtain a concealed-carry permit?", support: "conservative" },
            { code: "cces2013_gunsbackgroundchecks", text: "Do you support or oppose requiring criminal background checks on all gun sales?", support: "liberal" },
            { code: "ban_guns", text: "Do you agree or disagree that we should ban all guns?", support: "liberal" },
        ],
    },
    {
        title: "Health Care",
        questions: [
            { code: "cces2012_repeal.aca", text: "Would you support or oppose repealing the entire Affordable Care Act?", support: "conservative" },
            { code: "cces2018_medicare_for_all", text: "Would you support or oppose expanding Medicare to a single comprehensive public health care coverage program that would cover all Americans?", support: "liberal" },
            { code: "naes2004_universalhealthcare", text: "Do you support or oppose the policy of providing government-run health insurance to all Americans?", support: "liberal" },
            // CORRECTED (text): the original site showed the wording of a different item here (the same
            // text as naes2004_universalhealthcare). This item is the public option.
            { code: "health_public_option", text: "Do you agree or disagree with the policy of providing the option to purchase government-run insurance to all Americans?", support: "liberal" },
            { code: "health_subsidies", text: "Do you agree or disagree that we should subsidize health insurance for lower income people not receiving Medicare or Medicaid?", support: "liberal" },
            { code: "cces2021_medicaid.jobreq", text: "Do you support or oppose requiring able-bodied adults under 64 years of age who do not have dependents to have a job in order to receive Medicaid?", support: "conservative" },
            { code: "cces2023_expandmedicaid", text: "Do you support or oppose expanding Medicaid to cover individuals making less than $25,000 and families making less than $40,000 a year?", support: "liberal" },
        ],
    },
    {
        title: "Immigration",
        questions: [
            { code: "cces2020_imm.pathwaycitizen", text: "Would you support or oppose granting legal status to all illegal immigrants who have held jobs and paid taxes for at least 3 years, and not been convicted of any felony crimes?", support: "liberal" },
            { code: "cces2010_immborderpatrols", text: "Would you support or oppose increasing the number of border patrols on the US-Mexico border?", support: "conservative" },
            { code: "cces2018_borderwall", text: "Do you agree or disagree with the policy of building a wall on the southern US border?", support: "conservative" },
            // CORRECTED (text): the survey question has a second half, a pathway to citizenship with
            // conditions, which the original site left out.
            { code: "cces2020_dreamers", text: "Do you support or oppose providing permanent resident status to children of immigrants who were brought to the United States by their parents (also known as Dreamers), with a pathway to citizenship if they meet the citizenship requirements and commit no crimes?", support: "liberal" },
            { code: "criminal_immigration", text: "Do you agree or disagree with charging immigrants who enter the U.S. illegally with a federal crime?", support: "conservative" },
            { code: "deportation", text: "Do you agree or disagree with the policy of deporting all undocumented immigrants?", support: "conservative" },
            { code: "immigration_separation", text: "Do you agree or disagree with the policy of separating children from their parents when parents can be prosecuted for illegal entry into the US?", support: "conservative" },
            { code: "muslimban", text: "Do you agree or disagree with the policy of banning people from predominantly Muslim countries from entering the United States?", support: "conservative" },
            { code: "cces2024_asylum", text: "Do you support or oppose denying access to asylum for immigrants who cross the US-Mexico border illegally?", support: "conservative" },
        ],
    },
    {
        title: "LGBTQ Rights",
        questions: [
            // CORRECTED (periods): the published data files two differently worded survey questions
            // under this one code. The first was asked through 2016; the 2021-2024 numbers can only
            // come from the second, so each period is shown under the question asked in it.
            { id: "naes2004_stategaymarriage_legal", code: "naes2004_stategaymarriage", periods: [2012, 2016], text: "Do you favor or oppose allowing gays and lesbians to marry legally?", support: "liberal" },
            {
                id: "naes2004_stategaymarriage_recognition",
                code: "naes2004_stategaymarriage",
                periods: [2024],
                text: "Do you support or oppose requiring that all federal agencies recognize same-sex marriages and interracial marriages?",
                support: "liberal",
                note: "The data publishes these 2021–2024 numbers under the earlier question about allowing gays and lesbians to marry legally, last asked in 2016. The 2023 and 2024 surveys asked this question instead. The research team has not confirmed the match.",
            },
            { code: "cces2006_gaymarriageamendment", text: "Do you support or oppose a Constitutional Amendment banning gay marriage?", support: "conservative" },
            { code: "cces2018_bantransmilitary", text: "Would you support or oppose banning transgender people from serving in the military?", support: "conservative" },
        ],
    },
    {
        title: "Minimum Wage",
        questions: [
            // CORRECTED (text, periods): the surveys behind the 2017-2020 numbers asked about raising
            // "the minimum wage" (the word "federal" is not in them). The 2021-2024 numbers can only come
            // from a narrower question about federal contractors, so they are shown under that wording.
            { id: "minimumwage_15dollars_general", code: "minimumwage_15dollars", periods: [2020], text: "Do you agree or disagree with raising the minimum wage to $15 per hour?", support: "liberal" },
            {
                id: "minimumwage_15dollars_contractors",
                code: "minimumwage_15dollars",
                periods: [2024],
                text: "Do you support or oppose increasing the minimum wage paid to federal contractors to $15 an hour?",
                support: "liberal",
                note: "The data publishes these 2021–2024 numbers under the general question about a $15 minimum wage. The surveys of those years asked only this narrower question. The research team has not confirmed the match.",
            },
        ],
    },
    {
        title: "Reproductive Rights",
        questions: [
            { code: "cces2014_abortionalwaysallow", text: "Do you support or oppose always allowing a woman the right to obtain an abortion as a matter of choice?", support: "liberal" },
            { code: "cces2016_abortionalwaysillegal", text: "Do you support or oppose making abortions illegal in all circumstances?", support: "conservative" },
            { code: "cces2014_abortionlateterm", text: "Do you support or oppose prohibiting abortions after the 20th week of pregnancy?", support: "conservative" },
            { code: "abortion_conditions", text: "Do you support or oppose allowing abortion in cases other than rape, incest, or when the woman's life is in danger?", support: "liberal" },
            { code: "w_abortion_ultrasound", text: "Do you support or oppose requiring a waiting period and ultrasound before an abortion can be obtained?", support: "conservative" },
            // CORRECTED (data): the published numbers for this item are the share who DISAGREE, so the
            // site shows 100 minus them. The text and the coding were right.
            {
                code: "nationscape_abortion_lateterm", text: "Do you agree or disagree with permitting late-term abortion?", support: "liberal", invert: true,
                note: "The data publishes the share who disagree under this question, so this site shows 100 minus the published figure (Dane County, Wisconsin: published 59%, shown as 41% agree). Opposition is the majority view almost everywhere; in Wisconsin, Dane County (Madison) is the least opposed county. The research team has not confirmed the correction; see the Question audit.",
            },
            { code: "cces2023_contraceptives", text: "Do you support or oppose prohibiting government restrictions on the provision of, and access to, contraceptives?", support: "liberal" },
            { code: "cces2022_protectabortion", text: "Do you support or oppose prohibiting government restrictions on the provision of, and access to, abortion services?", support: "liberal" },
        ],
    },
    {
        title: "Taxes",
        questions: [
            { code: "raise_taxes_over_250k", text: "Do you agree or disagree with raising taxes on families making over $250,000?", support: "liberal" },
            { code: "raise_taxes_over_600k", text: "Do you agree or disagree with raising taxes on families making over $600,000?", support: "liberal" },
            { code: "naes2004_estatetax", text: "Do you support or oppose eliminating the estate tax?", support: "conservative" },
        ],
    },
    {
        title: "Race",
        questions: [
            { code: "reparations", text: "Do you agree or disagree that we should grant reparations payments to the descendants of slaves?", support: "liberal" },
        ],
    },
    {
        title: "Trade",
        questions: [
            { code: "cces2020_tariffschina", text: "Do you agree or disagree with imposing trade tariffs on Chinese goods?", support: "conservative" },
        ],
    },
    {
        title: "Labor",
        questions: [
            // CORRECTED (coding): the original site coded agreeing as the liberal answer. This is the
            // policy known as "right-to-work"; agreeing is the conservative position.
            {
                code: "right_to_work",
                text: "Do you agree or disagree with allowing people to work in unionized workplaces without paying union dues?",
                support: "conservative",
                note: "This policy is often called “right-to-work”. People on the left and the right answered the question almost alike, so the map shows very little pattern.",
            },
            { code: "guaranteed_jobs", text: "Do you agree or disagree with the policy of guaranteeing jobs for all Americans?", support: "liberal" },
        ],
    },
    {
        title: "Housing",
        questions: [
            { code: "cces2023_relaxzoning", text: "Do you support or oppose relaxing local zoning laws in your state to allow for construction of more apartments and condos?", support: "liberal" },
            { code: "cces2023_affordablehousing", text: "Do you support or oppose expanding federal tax incentives to encourage developers to build homes for people who make less than half of the average income in your area?", support: "liberal" },
        ],
    },
];

export const ALL_QUESTIONS = TOPICS.flatMap((topic) => topic.questions);
export const questionId = (question) => question.id || question.code;
export const DEFAULT_QUESTION = questionId(ALL_QUESTIONS[0]);

/** Whether this entry may show a period at all: entries limited with `periods` show only those. */
export const coversPeriod = (question, year) => !question.periods || question.periods.includes(Number(year));

/**
 * The periods (named by end year) this entry is expected to have estimates for, from the manifest
 * written at build time. Used for hints ("no data" marks, the national map's choice of period for
 * split entries). It never hides data: what is drawn comes from the live files.
 */
export function periodsOf(question) {
    const published = AVAILABILITY[question.code] || [];
    return question.periods ? published.filter((year) => question.periods.includes(year)) : published;
}

/**
 * Find a question by the "questioncode" of a page address.
 * That is normally an entry's id. An address copied from the original site carries a data code
 * instead, and two codes are split here into two entries by period; for those, pick the entry that
 * covers the period the address asks for (or, with no period, the most recent one, which is what the
 * original showed).
 */
export function questionById(id, period) {
    const exact = ALL_QUESTIONS.find((question) => questionId(question) === id);
    if (exact) return exact;
    const sharing = ALL_QUESTIONS.filter((question) => question.code === id);
    if (sharing.length <= 1) return sharing[0];
    const wanted = period === undefined || period === null || period === '' ? Math.max(...sharing.flatMap(periodsOf)) : Number(period);
    return sharing.find((question) => coversPeriod(question, wanted)) || sharing[0];
}

/** The most recent period this entry can show, or null. */
export function latestPeriodOf(question) {
    const periods = periodsOf(question);
    return periods.length ? periods[periods.length - 1] : null;
}
