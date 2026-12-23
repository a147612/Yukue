#!/usr/bin/env python3
"""Writes the iPhone shortcuts, unsigned. A Mac on macOS 27 or later signs them, since an older
one drops the automation: shortcuts sign --mode anyone --input <file> --output <file>.

Nobody's link is inside: the 捷徑 app asks for the address when a shortcut is added. It also
switches the automation off, until its owner has looked at it.
"""
import pathlib
import plistlib
import uuid

HERE = pathlib.Path(__file__).parent


def uid(name):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, f'yukue/{name}')).upper()


def out(name, of):
    return {'Type': 'ActionOutput', 'OutputUUID': uid(of), 'OutputName': name}


def text(*parts):
    """A text field: plain strings and variables, one after the other."""
    s, at = '', {}
    for p in parts:
        if isinstance(p, dict):
            at[f'{{{len(s)}, 1}}'] = p
            p = '\ufffc'
        s += p
    return {'WFSerializationType': 'WFTextTokenString', 'Value': {'string': s, **({'attachmentsByRange': at} if at else {})}}


def action(kind, **p):
    return {'WFWorkflowActionIdentifier': f'is.workflow.actions.{kind}', 'WFWorkflowActionParameters': p}


def body(**fields):
    items = [{'WFItemType': 0, 'WFKey': text(k), 'WFValue': v} for k, v in fields.items()]
    return {'WFSerializationType': 'WFDictionaryFieldValue', 'Value': {'WFDictionaryFieldValueItems': items}}


def workflow(actions, ask_at, question, inputs):
    return {
        'WFWorkflowMinimumClientVersion': 900, 'WFWorkflowMinimumClientVersionString': '900', 'WFWorkflowClientVersion': '2607.0.2',
        'WFWorkflowIcon': {'WFWorkflowIconStartColor': 255, 'WFWorkflowIconGlyphNumber': 59446},
        'WFWorkflowTypes': [], 'WFWorkflowInputContentItemClasses': inputs, 'WFWorkflowOutputContentItemClasses': [], 'WFWorkflowHasOutputFallback': False,
        'WFWorkflowHasShortcutInputVariables': bool(inputs),
        'WFWorkflowImportQuestions': [{'ActionIndex': ask_at, 'Category': 'Parameter', 'ParameterKey': 'WFURL', 'DefaultValue': '', 'Text': question}],
        'WFWorkflowActions': actions,
    }


# A button on the widget passes its line on, to be looked at and changed before it is sent.
ADD = workflow([
    action('ask', UUID=uid('ask'), WFInputType='Text', WFAskActionPrompt='花了什麼？像這樣：雞肉飯 110', WFAskActionDefaultAnswer=text({'Type': 'ExtensionInput'})),
    action('downloadurl', UUID=uid('send'), WFURL='', WFHTTPMethod='POST', ShowHeaders=False, WFHTTPBodyType='JSON', WFJSONValues=body(text=text(out('Ask for Input', 'ask')))),
    action('getvalueforkey', UUID=uid('said'), WFGetDictionaryValueType='Value', WFDictionaryKey='text', WFInput={'WFSerializationType': 'WFTextTokenAttachment', 'Value': out('Contents of URL', 'send')}),
    action('notification', WFNotificationActionTitle='ゆくえ', WFNotificationActionBody=text(out('Dictionary Value', 'said')), WFNotificationActionSound=False),
], 1, '貼上在ゆくえ「Claude 和捷徑」複製的網址', ['WFStringContentItem'])



def told(prop, by):
    """A part of the notification that set the shortcut off."""
    return text({'Type': 'TriggerOutput', 'TriggerIdentifier': by, 'OutputName': 'Notification',
                 'Aggrandizements': [{'Type': 'WFPropertyVariableAggrandizement', 'PropertyName': prop}]})


def holds(prop, word):
    # Unlike the filters of other actions: 0 is "contains", and the value goes by the name of the property.
    return {'Property': prop, 'Operator': 0, 'Removable': True, 'Values': {prop: word}}


def notice(name, app=None, any_of=()):
    """通知記帳: passes a notification on to ゆくえ, which keeps payments and drops the rest."""
    by = uid(name)
    when = {'__enabled__': True, '__notify__': False, '__show_confirmation__': False}
    if app:
        when['SelectedApps'] = app
    if any_of:
        when['Conditions'] = {'WFSerializationType': 'WFContentPredicateTableTemplate', 'Value': {
            'WFActionParameterFilterPrefix': 0, 'WFContentPredicateBoundedDate': False, 'WFActionParameterFilterTemplates': [holds(*x) for x in any_of]}}
    w = workflow([
        action('downloadurl', UUID=uid(name + ' send'), WFURL='', WFHTTPMethod='POST', ShowHeaders=False, WFHTTPBodyType='JSON',
               WFJSONValues=body(app=told('App', by), title=told('Title', by), subtitle=told('Subtitle', by), body=told('Body', by))),
    ], 0, '貼上在ゆくえ「Claude 和捷徑」複製的網址', [])
    w['WFWorkflowTriggers'] = [{'WFTriggerIdentifier': 'WFNotificationTrigger', 'WFTriggerUUID': by, 'WFTriggerSerializedParameters': when}]
    return w


# Which bank it is stays with its owner, who picks the app when adding this one.
BANK = notice('notice bank')
# Chats are nobody's business: only what looks like LINE Pay or a bank's own account is passed on.
LINE = notice('notice line', {'BundleIdentifier': 'jp.naver.line', 'Name': 'LINE', 'TeamIdentifier': 'VUTU7AKEUR'},
              # The system also keeps the last word by itself, so the one that matters most comes last.
              [('Title', '信用卡'), ('Title', '銀行'), ('Title', 'LINE Pay')])

if __name__ == '__main__':
    for name, w in {'add.shortcut': ADD, 'notice-bank.shortcut': BANK, 'notice-line.shortcut': LINE}.items():
        (HERE / name).write_bytes(plistlib.dumps(w, fmt=plistlib.FMT_BINARY))
        print(name)
